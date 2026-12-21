package pos

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/catalog"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/tax"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

var (
	// ErrPaymentMismatch indicates payment amounts do not balance the server-computed grand total.
	ErrPaymentMismatch = errors.New("payment total does not match order grand total")
	// ErrLocationMismatch indicates register/shift/order locations disagree or violate cashier assignment.
	ErrLocationMismatch = errors.New("location or register assignment mismatch")
	// ErrPriceMismatch indicates an online order sent a price different from the catalog price.
	ErrPriceMismatch = errors.New("online order unit_price does not match catalog price")
	// ErrFractionalQtyNotAllowed indicates a non-integer qty was submitted for a discrete product.
	ErrFractionalQtyNotAllowed = errors.New("fractional quantity is not allowed for this product")
	// ErrInvalidOrderTime indicates occurred_at is in the future or too far in the past.
	ErrInvalidOrderTime = errors.New("order occurred_at timestamp is outside the allowed window")
	// ErrSelfApprovalBlocked indicates a non-OWNER supervisor cannot approve their own order return.
	ErrSelfApprovalBlocked = errors.New("supervisors cannot approve returns for their own orders")

	validPaymentMethods = map[string]bool{
		"CASH":          true,
		"QRIS_DYNAMIC":  true,
		"QRIS_STATIC":   true,
		"CARD_EDC":      true,
		"BANK_TRANSFER": true,
		"CREDIT_TERMS":  true,
	}

	trivialPINs = map[string]bool{
		"12345678": true,
		"00000000": true,
		"11111111": true,
		"87654321": true,
		"123456789": true,
		"99999999": true,
	}

	dummyPINHash string
)

func init() {
	if h, err := auth.HashPassword("DummySupervisorPIN99!"); err == nil {
		dummyPINHash = h
	}
}

func validateRegisterAndUserLocationTx(ctx context.Context, tx pgx.Tx, tenantID, userID, locationID, registerID uuid.UUID) error {
	var regLocID uuid.UUID
	var locType string
	if err := tx.QueryRow(ctx, `
		SELECT r.location_id, l.location_type
		FROM registers r
		JOIN locations l ON l.tenant_id = r.tenant_id AND l.id = r.location_id
		WHERE r.tenant_id = $1 AND r.id = $2 AND r.is_active = TRUE
	`, tenantID, registerID).Scan(&regLocID, &locType); err != nil {
		return ErrLocationMismatch
	}
	if regLocID != locationID || locType != "STORE" {
		return ErrLocationMismatch
	}

	var assignCount int
	if err := tx.QueryRow(ctx, `
		SELECT COUNT(*) FROM user_location_assignments WHERE tenant_id = $1 AND user_id = $2
	`, tenantID, userID).Scan(&assignCount); err == nil && assignCount > 0 {
		var allowed bool
		_ = tx.QueryRow(ctx, `
			SELECT EXISTS(
				SELECT 1 FROM user_location_assignments
				WHERE tenant_id = $1 AND user_id = $2 AND location_id = $3
			)
		`, tenantID, userID, locationID).Scan(&allowed)
		if !allowed {
			return ErrLocationMismatch
		}
	}
	return nil
}

// Service orchestrates POS registers, blind close shifts, offline delta/FIFO sync,
// supervisor PIN returns, and Dynamic QRIS SSE payment intents.
// Note: pos NEVER imports internal/wms; all stock mutations go through core/inventory.LedgerService.
type Service struct {
	pool   *pgxpool.Pool
	ledger *inventory.LedgerService

	pinMu       sync.Mutex
	pinAttempts map[string]*pinLockState

	qrisMu   sync.Mutex
	qrisSubs map[uuid.UUID][]chan QRISIntent
}

type pinLockState struct {
	failures    int
	lockedUntil time.Time
}

// NewService creates a POS Service.
func NewService(pool *pgxpool.Pool, ledger *inventory.LedgerService) *Service {
	return &Service{
		pool:        pool,
		ledger:      ledger,
		pinAttempts: make(map[string]*pinLockState),
		qrisSubs:    make(map[uuid.UUID][]chan QRISIntent),
	}
}

type Register struct {
	ID         uuid.UUID `json:"id"`
	LocationID uuid.UUID `json:"location_id"`
	Code       string    `json:"code"`
	Name       string    `json:"name"`
	IsActive   bool      `json:"is_active"`
}

type Shift struct {
	ID                uuid.UUID        `json:"id"`
	LocationID        uuid.UUID        `json:"location_id"`
	RegisterID        uuid.UUID        `json:"register_id"`
	CashierID         uuid.UUID        `json:"cashier_id"`
	Status            string           `json:"status"`
	OpeningCash       decimal.Decimal  `json:"opening_cash"`
	ExpectedCash      decimal.Decimal  `json:"expected_cash"`
	ActualCashCounted *decimal.Decimal `json:"actual_cash_counted"`
	CashVariance      *decimal.Decimal `json:"cash_variance"`
	OpenedAt          time.Time        `json:"opened_at"`
	ClosedAt          *time.Time       `json:"closed_at"`
}

type SyncProduct struct {
	ID           uuid.UUID `json:"id"`
	SKU          string    `json:"sku"`
	Name         string    `json:"name"`
	CategoryName string    `json:"category_name"`
	BaseUomCode  string    `json:"base_uom_code"`
	TaxProfileID uuid.UUID `json:"tax_profile_id"`
	TaxCode      string    `json:"tax_code"`
	SyncSeq      int64     `json:"sync_seq"`
}

type SyncUOM struct {
	ID               uuid.UUID       `json:"id"`
	ProductID        uuid.UUID       `json:"product_id"`
	UomCode          string          `json:"uom_code"`
	UomName          string          `json:"uom_name"`
	ConversionToBase decimal.Decimal `json:"conversion_to_base"`
	IsBaseUom        bool            `json:"is_base_uom"`
	BaseSellingPrice decimal.Decimal `json:"base_selling_price"`
	SyncSeq          int64           `json:"sync_seq"`
}

type SyncBarcode struct {
	ID           uuid.UUID `json:"id"`
	ProductUomID uuid.UUID `json:"product_uom_id"`
	Barcode      string    `json:"barcode"`
	IsPrimary    bool      `json:"is_primary"`
}

type SyncTier struct {
	ID                uuid.UUID       `json:"id"`
	ProductUomID      uuid.UUID       `json:"product_uom_id"`
	CustomerGroupCode *string         `json:"customer_group_code"`
	MinQty            decimal.Decimal `json:"min_qty"`
	UnitPrice         decimal.Decimal `json:"unit_price"`
}

type SyncTaxProfile struct {
	ID            uuid.UUID       `json:"id"`
	Code          string          `json:"code"`
	Name          string          `json:"name"`
	StatutoryRate decimal.Decimal `json:"statutory_rate"`
	DPPFactor     decimal.Decimal `json:"dpp_factor"`
	EffectiveRate decimal.Decimal `json:"effective_rate"`
	IsInclusive   bool            `json:"is_inclusive"`
}

type SyncBalance struct {
	ProductID uuid.UUID       `json:"product_id"`
	QtyOnHand decimal.Decimal `json:"qty_on_hand"`
	AvgCost   decimal.Decimal `json:"avg_cost"`
}

type SyncPullResponse struct {
	LocationID   uuid.UUID        `json:"location_id"`
	SyncSeq      int64            `json:"sync_seq"`
	Products     []SyncProduct    `json:"products"`
	Uoms         []SyncUOM        `json:"uoms"`
	Barcodes     []SyncBarcode    `json:"barcodes"`
	PriceTiers   []SyncTier       `json:"price_tiers"`
	TaxProfiles  []SyncTaxProfile `json:"tax_profiles"`
	Registers    []Register       `json:"registers"`
	Balances     []SyncBalance    `json:"balances"`
	SyncedAt     time.Time        `json:"synced_at"`
}

type PushOrderLineInput struct {
	ProductID    uuid.UUID       `json:"product_id"`
	ProductUomID uuid.UUID       `json:"product_uom_id"`
	QtyUom       decimal.Decimal `json:"qty_uom"`
	UnitPrice    decimal.Decimal `json:"unit_price"`
}

type PushPaymentInput struct {
	Method         string          `json:"method"`
	Amount         decimal.Decimal `json:"amount"`
	TenderedAmount decimal.Decimal `json:"tendered_amount"`
	ChangeAmount   decimal.Decimal `json:"change_amount"`
	ExternalRef    string          `json:"external_ref"`
}

type PushOrderInput struct {
	ID               uuid.UUID            `json:"id"`
	LocationID       uuid.UUID            `json:"location_id"`
	RegisterID       uuid.UUID            `json:"register_id"`
	ShiftID          uuid.UUID            `json:"shift_id"`
	ReceiptNumber    string               `json:"receipt_number"`
	CustomerGroup    string               `json:"customer_group"`
	IsOfflineCreated bool                 `json:"is_offline_created"`
	OccurredAt       time.Time            `json:"occurred_at"`
	Items            []PushOrderLineInput `json:"items"`
	Payments         []PushPaymentInput   `json:"payments"`
}

type PushOrderResult struct {
	OrderID           uuid.UUID       `json:"order_id"`
	ReceiptNumber     string          `json:"receipt_number"`
	Status            string          `json:"status"`
	GrandTotal        decimal.Decimal `json:"grand_total"`
	HasPriceVariance  bool            `json:"has_price_variance"`
	HasStockException bool            `json:"has_stock_exception"`
	IdempotentReplay  bool            `json:"idempotent_replay"`
}

type OrderSummary struct {
	ID                uuid.UUID       `json:"id"`
	ReceiptNumber     string          `json:"receipt_number"`
	Status            string          `json:"status"`
	GrandTotal        decimal.Decimal `json:"grand_total"`
	IsOfflineCreated  bool            `json:"is_offline_created"`
	HasPriceVariance  bool            `json:"has_price_variance"`
	HasStockException bool            `json:"has_stock_exception"`
	OccurredAt        time.Time       `json:"occurred_at"`
}

type QRISIntent struct {
	ID          uuid.UUID       `json:"id"`
	LocationID  uuid.UUID       `json:"location_id"`
	Amount      decimal.Decimal `json:"amount"`
	QRPayload   string          `json:"qr_payload"`
	Status      string          `json:"status"`
	ExternalRef string          `json:"external_ref"`
	ExpiresAt   time.Time       `json:"expires_at"`
	PaidAt      *time.Time      `json:"paid_at,omitempty"`
}

func (s *Service) ListRegisters(ctx context.Context, tenantID uuid.UUID) ([]Register, error) {
	var items []Register
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, location_id, code, name, is_active FROM registers ORDER BY code ASC
		`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var r Register
			if err := rows.Scan(&r.ID, &r.LocationID, &r.Code, &r.Name, &r.IsActive); err != nil {
				return err
			}
			items = append(items, r)
		}
		return rows.Err()
	})
	if items == nil {
		items = []Register{}
	}
	return items, err
}

func (s *Service) CreateRegister(ctx context.Context, tenantID, locationID uuid.UUID, code, name string) (Register, bool, error) {
	code = strings.ToUpper(strings.TrimSpace(code))
	name = strings.TrimSpace(name)
	if code == "" || name == "" {
		return Register{}, false, errors.New("register code and name are required")
	}
	reg := Register{ID: uuid.Must(uuid.NewV7()), LocationID: locationID, Code: code, Name: name, IsActive: true}
	var quotaExceeded bool
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var maxRegs, curRegs int
		if err := tx.QueryRow(ctx, `SELECT max_registers FROM tenant_entitlements WHERE tenant_id = $1`, tenantID).Scan(&maxRegs); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT COUNT(*) FROM registers WHERE tenant_id = $1`, tenantID).Scan(&curRegs); err != nil {
			return err
		}
		if maxRegs > 0 && curRegs >= maxRegs {
			quotaExceeded = true
			return nil
		}
		_, err := tx.Exec(ctx, `
			INSERT INTO registers (id, tenant_id, location_id, code, name) VALUES ($1, $2, $3, $4, $5)
		`, reg.ID, tenantID, reg.LocationID, reg.Code, reg.Name)
		return err
	})
	return reg, quotaExceeded, err
}

func (s *Service) GetActiveShift(ctx context.Context, tenantID, registerID uuid.UUID) (*Shift, error) {
	var out *Shift
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var sh Shift
		err := tx.QueryRow(ctx, `
			SELECT id, location_id, register_id, cashier_id, status, opening_cash, expected_cash,
			       actual_cash_counted, cash_variance, opened_at, closed_at
			FROM pos_shifts
			WHERE register_id = $1 AND status = 'OPEN'
			ORDER BY opened_at DESC
			LIMIT 1
		`, registerID).Scan(
			&sh.ID, &sh.LocationID, &sh.RegisterID, &sh.CashierID, &sh.Status, &sh.OpeningCash, &sh.ExpectedCash,
			&sh.ActualCashCounted, &sh.CashVariance, &sh.OpenedAt, &sh.ClosedAt,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		out = &sh
		return nil
	})
	return out, err
}

func (s *Service) OpenShift(ctx context.Context, tenantID, cashierID, shiftID, locationID, registerID uuid.UUID, openingCash decimal.Decimal) (Shift, error) {
	if openingCash.IsNegative() {
		return Shift{}, errors.New("opening_cash must be >= 0")
	}
	if shiftID == uuid.Nil {
		shiftID = uuid.Must(uuid.NewV7())
	}
	var out Shift
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := validateRegisterAndUserLocationTx(ctx, tx, tenantID, cashierID, locationID, registerID); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO pos_shifts (id, tenant_id, location_id, register_id, cashier_id, status, opening_cash, expected_cash, opened_at)
			VALUES ($1, $2, $3, $4, $5, 'OPEN', $6, $6, NOW())
			ON CONFLICT (id) DO NOTHING
		`, shiftID, tenantID, locationID, registerID, cashierID, openingCash.Round(2)); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			SELECT id, location_id, register_id, cashier_id, status, opening_cash, expected_cash,
			       actual_cash_counted, cash_variance, opened_at, closed_at
			FROM pos_shifts WHERE id = $1
		`, shiftID).Scan(
			&out.ID, &out.LocationID, &out.RegisterID, &out.CashierID, &out.Status, &out.OpeningCash, &out.ExpectedCash,
			&out.ActualCashCounted, &out.CashVariance, &out.OpenedAt, &out.ClosedAt,
		)
	})
	return out, err
}

func (s *Service) RecordCashMovement(ctx context.Context, tenantID, shiftID uuid.UUID, moveType string, amount decimal.Decimal, reason string) (Shift, error) {
	moveType = strings.ToUpper(strings.TrimSpace(moveType))
	if (moveType != "CASH_IN" && moveType != "CASH_OUT") || !amount.IsPositive() || strings.TrimSpace(reason) == "" {
		return Shift{}, errors.New("valid movement_type (CASH_IN|CASH_OUT), positive amount, and reason are required")
	}
	var out Shift
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM pos_shifts WHERE id = $1 FOR UPDATE`, shiftID).Scan(&status); err != nil {
			return err
		}
		if status != "OPEN" {
			return errors.New("shift is already CLOSED")
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO shift_cash_movements (id, tenant_id, shift_id, movement_type, amount, reason)
			VALUES ($1, $2, $3, $4, $5, $6)
		`, uuid.Must(uuid.NewV7()), tenantID, shiftID, moveType, amount.Round(2), strings.TrimSpace(reason)); err != nil {
			return err
		}
		delta := amount.Round(2)
		if moveType == "CASH_OUT" {
			delta = delta.Neg()
		}
		return tx.QueryRow(ctx, `
			UPDATE pos_shifts SET expected_cash = expected_cash + $1 WHERE id = $2
			RETURNING id, location_id, register_id, cashier_id, status, opening_cash, expected_cash,
			          actual_cash_counted, cash_variance, opened_at, closed_at
		`, delta, shiftID).Scan(
			&out.ID, &out.LocationID, &out.RegisterID, &out.CashierID, &out.Status, &out.OpeningCash, &out.ExpectedCash,
			&out.ActualCashCounted, &out.CashVariance, &out.OpenedAt, &out.ClosedAt,
		)
	})
	return out, err
}

func (s *Service) CloseShift(ctx context.Context, tenantID, shiftID uuid.UUID, actualCashCounted decimal.Decimal) (Shift, error) {
	if actualCashCounted.IsNegative() {
		return Shift{}, errors.New("actual_cash_counted must be >= 0")
	}
	var out Shift
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var status string
		var expectedCash decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT status, expected_cash FROM pos_shifts WHERE id = $1 FOR UPDATE
		`, shiftID).Scan(&status, &expectedCash); err != nil {
			return err
		}
		if status != "OPEN" {
			return errors.New("shift is already CLOSED")
		}
		counted := actualCashCounted.Round(2)
		variance := counted.Sub(expectedCash).Round(2)
		return tx.QueryRow(ctx, `
			UPDATE pos_shifts
			SET status = 'CLOSED', actual_cash_counted = $1, cash_variance = $2, closed_at = NOW()
			WHERE id = $3
			RETURNING id, location_id, register_id, cashier_id, status, opening_cash, expected_cash,
			          actual_cash_counted, cash_variance, opened_at, closed_at
		`, counted, variance, shiftID).Scan(
			&out.ID, &out.LocationID, &out.RegisterID, &out.CashierID, &out.Status, &out.OpeningCash, &out.ExpectedCash,
			&out.ActualCashCounted, &out.CashVariance, &out.OpenedAt, &out.ClosedAt,
		)
	})
	return out, err
}

func (s *Service) SyncPull(ctx context.Context, tenantID, locationID uuid.UUID, sinceSeq int64) (SyncPullResponse, error) {
	resp := SyncPullResponse{
		LocationID:  locationID,
		SyncSeq:     sinceSeq,
		Products:    []SyncProduct{},
		Uoms:        []SyncUOM{},
		Barcodes:    []SyncBarcode{},
		PriceTiers:  []SyncTier{},
		TaxProfiles: []SyncTaxProfile{},
		Registers:   []Register{},
		Balances:    []SyncBalance{},
		SyncedAt:    time.Now().UTC(),
	}

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		// 1. Products (incremental by sync_seq)
		pRows, err := tx.Query(ctx, `
			SELECT p.id, p.sku, p.name, COALESCE(p.category_name, ''), p.base_uom_code, p.tax_profile_id, tp.code, p.sync_seq
			FROM products p
			JOIN tax_profiles tp ON tp.id = p.tax_profile_id
			WHERE p.deleted_at IS NULL AND p.is_active = TRUE AND p.sync_seq > $1
			ORDER BY p.sync_seq ASC
		`, sinceSeq)
		if err != nil {
			return err
		}
		defer pRows.Close()
		for pRows.Next() {
			var it SyncProduct
			if err := pRows.Scan(&it.ID, &it.SKU, &it.Name, &it.CategoryName, &it.BaseUomCode, &it.TaxProfileID, &it.TaxCode, &it.SyncSeq); err != nil {
				return err
			}
			if it.SyncSeq > resp.SyncSeq {
				resp.SyncSeq = it.SyncSeq
			}
			resp.Products = append(resp.Products, it)
		}
		if pRows.Err() != nil {
			return pRows.Err()
		}

		// 2. UOMs, Barcodes, Price Tiers
		uRows, err := tx.Query(ctx, `
			SELECT pu.id, pu.product_id, pu.uom_code, pu.uom_name, pu.conversion_to_base, pu.is_base_uom, pu.base_selling_price, pu.sync_seq
			FROM product_uoms pu
			JOIN products p ON p.id = pu.product_id
			WHERE p.deleted_at IS NULL AND pu.is_sellable_pos = TRUE AND pu.sync_seq > $1
			ORDER BY pu.sync_seq ASC
		`, sinceSeq)
		if err != nil {
			return err
		}
		defer uRows.Close()
		for uRows.Next() {
			var u SyncUOM
			if err := uRows.Scan(&u.ID, &u.ProductID, &u.UomCode, &u.UomName, &u.ConversionToBase, &u.IsBaseUom, &u.BaseSellingPrice, &u.SyncSeq); err != nil {
				return err
			}
			if u.SyncSeq > resp.SyncSeq {
				resp.SyncSeq = u.SyncSeq
			}
			resp.Uoms = append(resp.Uoms, u)
		}
		if uRows.Err() != nil {
			return uRows.Err()
		}

		bRows, err := tx.Query(ctx, `
			SELECT id, product_uom_id, barcode, is_primary FROM product_barcodes ORDER BY is_primary DESC
		`)
		if err != nil {
			return err
		}
		defer bRows.Close()
		for bRows.Next() {
			var b SyncBarcode
			if err := bRows.Scan(&b.ID, &b.ProductUomID, &b.Barcode, &b.IsPrimary); err != nil {
				return err
			}
			resp.Barcodes = append(resp.Barcodes, b)
		}
		if bRows.Err() != nil {
			return bRows.Err()
		}

		tRows, err := tx.Query(ctx, `
			SELECT id, product_uom_id, customer_group_code, min_qty, unit_price FROM price_tiers ORDER BY min_qty ASC
		`)
		if err != nil {
			return err
		}
		defer tRows.Close()
		for tRows.Next() {
			var pt SyncTier
			if err := tRows.Scan(&pt.ID, &pt.ProductUomID, &pt.CustomerGroupCode, &pt.MinQty, &pt.UnitPrice); err != nil {
				return err
			}
			resp.PriceTiers = append(resp.PriceTiers, pt)
		}
		if tRows.Err() != nil {
			return tRows.Err()
		}

		tpRows, err := tx.Query(ctx, `
			SELECT id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive FROM tax_profiles
		`)
		if err != nil {
			return err
		}
		defer tpRows.Close()
		for tpRows.Next() {
			var tp SyncTaxProfile
			if err := tpRows.Scan(&tp.ID, &tp.Code, &tp.Name, &tp.StatutoryRate, &tp.DPPFactor, &tp.EffectiveRate, &tp.IsInclusive); err != nil {
				return err
			}
			resp.TaxProfiles = append(resp.TaxProfiles, tp)
		}
		if tpRows.Err() != nil {
			return tpRows.Err()
		}

		rRows, err := tx.Query(ctx, `
			SELECT id, location_id, code, name, is_active FROM registers WHERE location_id = $1 AND is_active = TRUE ORDER BY code ASC
		`, locationID)
		if err != nil {
			return err
		}
		defer rRows.Close()
		for rRows.Next() {
			var r Register
			if err := rRows.Scan(&r.ID, &r.LocationID, &r.Code, &r.Name, &r.IsActive); err != nil {
				return err
			}
			resp.Registers = append(resp.Registers, r)
		}
		if rRows.Err() != nil {
			return rRows.Err()
		}

		balRows, err := tx.Query(ctx, `
			SELECT product_id, qty_on_hand, avg_cost FROM stock_balances WHERE location_id = $1
		`, locationID)
		if err != nil {
			return err
		}
		defer balRows.Close()
		for balRows.Next() {
			var b SyncBalance
			if err := balRows.Scan(&b.ProductID, &b.QtyOnHand, &b.AvgCost); err != nil {
				return err
			}
			resp.Balances = append(resp.Balances, b)
		}
		return balRows.Err()
	})

	return resp, err
}

func (s *Service) SyncPush(ctx context.Context, tenantID, cashierID uuid.UUID, orders []PushOrderInput) ([]PushOrderResult, error) {
	if len(orders) == 0 {
		return nil, errors.New("at least one sales order is required")
	}
	results := make([]PushOrderResult, 0, len(orders))
	for _, ord := range orders {
		res, err := s.commitSingleOrder(ctx, tenantID, cashierID, ord)
		if err != nil {
			return results, err
		}
		results = append(results, res)
	}
	return results, nil
}

func (s *Service) commitSingleOrder(ctx context.Context, tenantID, cashierID uuid.UUID, ord PushOrderInput) (PushOrderResult, error) {
	if ord.ID == uuid.Nil {
		return PushOrderResult{}, errors.New("order id (UUIDv7) is required for idempotency")
	}
	if len(ord.Items) == 0 || len(ord.Payments) == 0 {
		return PushOrderResult{}, errors.New("order requires items and payments")
	}
	nowUTC := time.Now().UTC()
	if ord.OccurredAt.IsZero() {
		ord.OccurredAt = nowUTC
	} else {
		occ := ord.OccurredAt.UTC()
		if occ.After(nowUTC.Add(5*time.Minute)) || occ.Before(nowUTC.Add(-30*24*time.Hour)) {
			return PushOrderResult{}, ErrInvalidOrderTime
		}
		ord.OccurredAt = occ
	}
	receiptNo := strings.TrimSpace(ord.ReceiptNumber)
	if receiptNo == "" {
		receiptNo = "POS-" + ord.ID.String()[:8]
	}

	rawOrderBytes, _ := json.Marshal(ord)
	reqHashBytes := sha256.Sum256(rawOrderBytes)
	reqHash := hex.EncodeToString(reqHashBytes[:])

	var result PushOrderResult
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		// 1. Idempotency check by client UUIDv7 order_id
		var cachedBody []byte
		idErr := tx.QueryRow(ctx, `
			SELECT response_body FROM idempotency_keys WHERE tenant_id = $1 AND idem_key = $2
		`, tenantID, ord.ID).Scan(&cachedBody)
		if idErr == nil && len(cachedBody) > 0 {
			if uErr := json.Unmarshal(cachedBody, &result); uErr == nil {
				result.IdempotentReplay = true
				return nil
			}
		} else if idErr != nil && !errors.Is(idErr, pgx.ErrNoRows) {
			return idErr
		}

		// F2-05: Enforce register <-> location <-> store type and cashier location assignment.
		if err := validateRegisterAndUserLocationTx(ctx, tx, tenantID, cashierID, ord.LocationID, ord.RegisterID); err != nil {
			return err
		}

		// Ensure shift exists for offline-created shifts if needed; if it already exists verify location/register match.
		var exShiftLoc, exShiftReg uuid.UUID
		shErr := tx.QueryRow(ctx, `
			SELECT location_id, register_id FROM pos_shifts WHERE tenant_id = $1 AND id = $2
		`, tenantID, ord.ShiftID).Scan(&exShiftLoc, &exShiftReg)
		if shErr == nil {
			if exShiftLoc != ord.LocationID || exShiftReg != ord.RegisterID {
				return ErrLocationMismatch
			}
		} else if errors.Is(shErr, pgx.ErrNoRows) {
			if _, err := tx.Exec(ctx, `
				INSERT INTO pos_shifts (id, tenant_id, location_id, register_id, cashier_id, status, opening_cash, expected_cash, opened_at)
				VALUES ($1, $2, $3, $4, $5, 'OPEN', 0, 0, $6)
				ON CONFLICT (id) DO NOTHING
			`, ord.ShiftID, tenantID, ord.LocationID, ord.RegisterID, cashierID, ord.OccurredAt); err != nil {
				return err
			}
		} else {
			return shErr
		}

		type computedLine struct {
			itemID      uuid.UUID
			prodID      uuid.UUID
			uomID       uuid.UUID
			qtyUom      decimal.Decimal
			conv        decimal.Decimal
			qtyBase     decimal.Decimal
			unitPrice   decimal.Decimal
			discountAmt decimal.Decimal
			taxAmt      decimal.Decimal
			lineTotal   decimal.Decimal
		}

		computedLines := make([]computedLine, 0, len(ord.Items))
		movements := make([]inventory.MovementInput, 0, len(ord.Items))

		subtotal := decimal.Zero
		totalDiscount := decimal.Zero
		totalDPP := decimal.Zero
		totalDPPOther := decimal.Zero
		totalTax := decimal.Zero
		grandTotal := decimal.Zero
		hasPriceVariance := false

		for _, ln := range ord.Items {
			if !ln.QtyUom.IsPositive() || ln.UnitPrice.IsNegative() {
				return errors.New("item qty_uom must be > 0 and unit_price >= 0")
			}
			var conv, baseSellingPrice decimal.Decimal
			var allowDecimalQty bool
			var prof tax.Profile
			if err := tx.QueryRow(ctx, `
				SELECT pu.conversion_to_base, pu.base_selling_price, p.allow_decimal_qty,
				       tp.code, tp.name, tp.statutory_rate, tp.dpp_factor, tp.effective_rate, tp.is_inclusive
				FROM product_uoms pu
				JOIN products p ON p.id = pu.product_id
				JOIN tax_profiles tp ON tp.id = p.tax_profile_id
				WHERE pu.id = $1 AND pu.product_id = $2
			`, ln.ProductUomID, ln.ProductID).Scan(
				&conv, &baseSellingPrice, &allowDecimalQty,
				&prof.Code, &prof.Name, &prof.StatutoryRate, &prof.DPPFactor, &prof.EffectiveRate, &prof.IsInclusive,
			); err != nil {
				return fmt.Errorf("lookup product uom: %w", err)
			}
			if !allowDecimalQty && !ln.QtyUom.IsInteger() {
				return ErrFractionalQtyNotAllowed
			}

			var tiers []catalog.PriceTier
			tRows, err := tx.Query(ctx, `
				SELECT id, customer_group_code, min_qty, unit_price, valid_from, valid_until
				FROM price_tiers WHERE product_uom_id = $1
			`, ln.ProductUomID)
			if err != nil {
				return err
			}
			for tRows.Next() {
				var pt catalog.PriceTier
				if sErr := tRows.Scan(&pt.ID, &pt.CustomerGroupCode, &pt.MinQty, &pt.UnitPrice, &pt.ValidFrom, &pt.ValidUntil); sErr != nil {
					tRows.Close()
					return sErr
				}
				tiers = append(tiers, pt)
			}
			tRows.Close()

			serverPrice, savingsPerUnit, _ := catalog.ResolveUnitPrice(baseSellingPrice, ln.QtyUom, ord.CustomerGroup, tiers, ord.OccurredAt)
			clientPrice := ln.UnitPrice.Round(2)
			if !clientPrice.Equal(serverPrice) {
				if !ord.IsOfflineCreated {
					return ErrPriceMismatch
				}
				hasPriceVariance = true
			}

			lineGross := clientPrice.Mul(ln.QtyUom).Round(2)
			lineDiscount := savingsPerUnit.Mul(ln.QtyUom).Round(2)
			tb := tax.CalculateLineTax(lineGross, prof)
			qtyBase := catalog.ConvertToBase(ln.QtyUom, conv)

			subtotal = subtotal.Add(baseSellingPrice.Mul(ln.QtyUom).Round(2))
			totalDiscount = totalDiscount.Add(lineDiscount)
			totalDPP = totalDPP.Add(tb.BaseAmount)
			totalDPPOther = totalDPPOther.Add(tb.DPPOtherValue)
			totalTax = totalTax.Add(tb.TaxAmount)
			grandTotal = grandTotal.Add(tb.TotalAmount)

			computedLines = append(computedLines, computedLine{
				itemID:      uuid.Must(uuid.NewV7()),
				prodID:      ln.ProductID,
				uomID:       ln.ProductUomID,
				qtyUom:      ln.QtyUom.Round(4),
				conv:        conv,
				qtyBase:     qtyBase,
				unitPrice:   clientPrice,
				discountAmt: lineDiscount,
				taxAmt:      tb.TaxAmount,
				lineTotal:   tb.TotalAmount,
			})

			movements = append(movements, inventory.MovementInput{
				LocationID: ord.LocationID,
				ProductID:  ln.ProductID,
				TxType:     "POS_SALE",
				RefType:    "SALES_ORDER",
				RefID:      ord.ID,
				RefNumber:  receiptNo,
				QtyDelta:   qtyBase.Neg(),
				Notes:      "POS checkout " + receiptNo,
				OccurredAt: ord.OccurredAt,
			})
		}

		// F2-04: Validate payment methods, tender/change arithmetic, and exact total balance BEFORE mutating inventory or orders.
		tol := decimal.NewFromFloat(0.01)
		sumPayments := decimal.Zero
		for _, pay := range ord.Payments {
			method := strings.ToUpper(strings.TrimSpace(pay.Method))
			if method == "" {
				method = "CASH"
			}
			if !validPaymentMethods[method] {
				return ErrPaymentMismatch
			}
			amt := pay.Amount.Round(2)
			if !amt.IsPositive() {
				return ErrPaymentMismatch
			}
			if method == "CASH" {
				tendered := pay.TenderedAmount.Round(2)
				change := pay.ChangeAmount.Round(2)
				if tendered.LessThan(amt) || change.IsNegative() {
					return ErrPaymentMismatch
				}
				if tendered.Sub(amt).Sub(change).Abs().GreaterThan(tol) {
					return ErrPaymentMismatch
				}
			}
			sumPayments = sumPayments.Add(amt)
		}
		if sumPayments.Sub(grandTotal.Round(2)).Abs().GreaterThan(tol) {
			return ErrPaymentMismatch
		}

		// Deduct inventory through Unified Inventory.LedgerService.
		// Offline receipts preserve financial auditability via SAVEPOINT + has_stock_exception if stock ran short offline.
		hasStockException := false
		cogsByProd := make(map[uuid.UUID]decimal.Decimal)

		if _, err := tx.Exec(ctx, "SAVEPOINT sp_pos_ledger"); err != nil {
			return err
		}
		movResults, movErr := s.ledger.RecordMovementsTx(ctx, tx, tenantID, cashierID, movements)
		if movErr != nil {
			var insuff *inventory.InsufficientStockError
			if ord.IsOfflineCreated && errors.As(movErr, &insuff) {
				if _, rbErr := tx.Exec(ctx, "ROLLBACK TO SAVEPOINT sp_pos_ledger"); rbErr != nil {
					return rbErr
				}
				hasStockException = true
			} else {
				return movErr
			}
		} else {
			if _, relErr := tx.Exec(ctx, "RELEASE SAVEPOINT sp_pos_ledger"); relErr != nil {
				return relErr
			}
			for _, mr := range movResults {
				cogsByProd[mr.ProductID] = mr.UnitCost
			}
		}

		if _, err := tx.Exec(ctx, `
			INSERT INTO sales_orders (
				id, tenant_id, location_id, register_id, shift_id, receipt_number, cashier_id, status,
				subtotal_amount, discount_amount, dpp_amount, dpp_other_val_amount, tax_amount, rounding_amount, grand_total,
				is_offline_created, has_stock_exception, has_price_variance, occurred_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, 'COMPLETED', $8, $9, $10, $11, $12, 0, $13, $14, $15, $16, $17)
		`, ord.ID, tenantID, ord.LocationID, ord.RegisterID, ord.ShiftID, receiptNo, cashierID,
			subtotal.Round(2), totalDiscount.Round(2), totalDPP.Round(2), totalDPPOther.Round(2), totalTax.Round(2), grandTotal.Round(2),
			ord.IsOfflineCreated, hasStockException, hasPriceVariance, ord.OccurredAt); err != nil {
			return err
		}

		for _, cl := range computedLines {
			cogs := cogsByProd[cl.prodID]
			if _, err := tx.Exec(ctx, `
				INSERT INTO sales_order_items (
					id, tenant_id, sales_order_id, product_id, product_uom_id, qty_uom, conversion_to_base, qty_base,
					unit_price, discount_amount, tax_amount, line_total, cogs_unit_amount
				) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
			`, cl.itemID, tenantID, ord.ID, cl.prodID, cl.uomID, cl.qtyUom, cl.conv, cl.qtyBase,
				cl.unitPrice, cl.discountAmt, cl.taxAmt, cl.lineTotal, cogs); err != nil {
				return err
			}
		}

		cashAdded := decimal.Zero
		for _, pay := range ord.Payments {
			method := strings.ToUpper(strings.TrimSpace(pay.Method))
			if method == "" {
				method = "CASH"
			}
			if _, err := tx.Exec(ctx, `
				INSERT INTO sales_payments (id, tenant_id, sales_order_id, method, amount, tendered_amount, change_amount, external_ref, paid_at)
				VALUES ($1, $2, $3, $4, $5, $6, $7, NULLIF($8, ''), $9)
			`, uuid.Must(uuid.NewV7()), tenantID, ord.ID, method, pay.Amount.Round(2), pay.TenderedAmount.Round(2), pay.ChangeAmount.Round(2), pay.ExternalRef, ord.OccurredAt); err != nil {
				return err
			}
			if method == "CASH" {
				cashAdded = cashAdded.Add(pay.Amount.Round(2))
			}
		}

		if cashAdded.IsPositive() {
			if _, err := tx.Exec(ctx, `
				UPDATE pos_shifts SET expected_cash = expected_cash + $1 WHERE id = $2
			`, cashAdded, ord.ShiftID); err != nil {
				return err
			}
		}

		if hasStockException {
			exPayload, _ := json.Marshal(map[string]any{"order_id": ord.ID, "receipt_number": receiptNo})
			if _, err := tx.Exec(ctx, `
				INSERT INTO outbox_events (id, tenant_id, event_type, payload)
				VALUES ($1, $2, 'pos.stock_exception', $3)
			`, uuid.Must(uuid.NewV7()), tenantID, exPayload); err != nil {
				return err
			}
		}

		result = PushOrderResult{
			OrderID:           ord.ID,
			ReceiptNumber:     receiptNo,
			Status:            "COMPLETED",
			GrandTotal:        grandTotal.Round(2),
			HasPriceVariance:  hasPriceVariance,
			HasStockException: hasStockException,
			IdempotentReplay:  false,
		}
		resBytes, _ := json.Marshal(result)
		_, err := tx.Exec(ctx, `
			INSERT INTO idempotency_keys (tenant_id, idem_key, request_hash, status_code, response_body)
			VALUES ($1, $2, $3, 201, $4)
			ON CONFLICT (tenant_id, idem_key) DO NOTHING
		`, tenantID, ord.ID, reqHash, resBytes)
		return err
	})

	return result, err
}

func (s *Service) ListRecentOrders(ctx context.Context, tenantID uuid.UUID) ([]OrderSummary, error) {
	return s.ListRecentOrdersForUser(ctx, tenantID, uuid.Nil, "")
}

func (s *Service) ListRecentOrdersForUser(ctx context.Context, tenantID, userID uuid.UUID, roleCode string) ([]OrderSummary, error) {
	var items []OrderSummary
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		filterByAssigned := false
		if strings.EqualFold(roleCode, "CASHIER") && userID != uuid.Nil {
			var cnt int
			if cErr := tx.QueryRow(ctx, `SELECT COUNT(*) FROM user_location_assignments WHERE tenant_id = $1 AND user_id = $2`, tenantID, userID).Scan(&cnt); cErr == nil && cnt > 0 {
				filterByAssigned = true
			}
		}

		var rows pgx.Rows
		var err error
		if filterByAssigned {
			rows, err = tx.Query(ctx, `
				SELECT id, receipt_number, status, grand_total, is_offline_created, has_price_variance, has_stock_exception, occurred_at
				FROM sales_orders
				WHERE location_id IN (
					SELECT location_id FROM user_location_assignments WHERE tenant_id = $1 AND user_id = $2
				)
				ORDER BY occurred_at DESC
				LIMIT 50
			`, tenantID, userID)
		} else {
			rows, err = tx.Query(ctx, `
				SELECT id, receipt_number, status, grand_total, is_offline_created, has_price_variance, has_stock_exception, occurred_at
				FROM sales_orders
				ORDER BY occurred_at DESC
				LIMIT 50
			`)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var it OrderSummary
			if err := rows.Scan(&it.ID, &it.ReceiptNumber, &it.Status, &it.GrandTotal, &it.IsOfflineCreated, &it.HasPriceVariance, &it.HasStockException, &it.OccurredAt); err != nil {
				return err
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if items == nil {
		items = []OrderSummary{}
	}
	return items, err
}

// SetSupervisorPIN sets an Argon2id PIN (8+ chars) for void/return overrides.
func (s *Service) SetSupervisorPIN(ctx context.Context, tenantID, userID uuid.UUID, pin string) error {
	cleanPIN := strings.TrimSpace(pin)
	if len(cleanPIN) < 8 || len(cleanPIN) > 64 {
		return errors.New("supervisor PIN/passcode must be between 8 and 64 characters")
	}
	var isDemo bool
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT COALESCE(is_demo, FALSE) FROM tenants WHERE id = $1`, tenantID).Scan(&isDemo)
	})
	if !isDemo && trivialPINs[cleanPIN] {
		return errors.New("supervisor PIN is too weak; avoid sequential or repeated digits")
	}
	hash, err := auth.HashPassword(cleanPIN)
	if err != nil {
		return err
	}
	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `UPDATE users SET supervisor_pin_hash = $1 WHERE id = $2`, hash, userID)
		return execErr
	})
}

// ReturnOrder verifies Supervisor PIN (constant-time anti-enumeration + 5-attempt / 15-min lockout),
// enforces non-self-approval for non-OWNER supervisors, records sales_returns, and restocks POS_RETURN.
func (s *Service) ReturnOrder(ctx context.Context, tenantID, orderID uuid.UUID, supervisorEmail, pin, restockCondition, reason string) error {
	restockCondition = strings.ToUpper(strings.TrimSpace(restockCondition))
	if restockCondition != "RESTOCKABLE" && restockCondition != "DAMAGED" {
		return errors.New("restock_condition must be RESTOCKABLE or DAMAGED")
	}
	if strings.TrimSpace(reason) == "" {
		return errors.New("return reason is required")
	}

	normEmail := strings.ToLower(strings.TrimSpace(supervisorEmail))
	lockKey := tenantID.String() + ":" + normEmail
	s.pinMu.Lock()
	ls, exists := s.pinAttempts[lockKey]
	if exists && time.Now().Before(ls.lockedUntil) {
		s.pinMu.Unlock()
		return errors.New("supervisor PIN temporarily locked; retry in 15 minutes")
	}
	s.pinMu.Unlock()

	var supervisorID uuid.UUID
	var supervisorRole string
	var pinHash *string
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			SELECT id, role_code, supervisor_pin_hash
			FROM users
			WHERE LOWER(email) = $1 AND role_code IN ('OWNER', 'MANAGER') AND is_active = TRUE
		`, normEmail).Scan(&supervisorID, &supervisorRole, &pinHash)
	})

	hashToCheck := dummyPINHash
	hasRealHash := err == nil && pinHash != nil && *pinHash != ""
	if hasRealHash {
		hashToCheck = *pinHash
	}
	ok, verErr := auth.VerifyPassword(strings.TrimSpace(pin), hashToCheck)
	if !hasRealHash || verErr != nil || !ok {
		s.pinMu.Lock()
		st, found := s.pinAttempts[lockKey]
		if !found {
			st = &pinLockState{}
			s.pinAttempts[lockKey] = st
		}
		st.failures++
		if st.failures >= 5 {
			st.lockedUntil = time.Now().Add(15 * time.Minute)
			st.failures = 0
		}
		s.pinMu.Unlock()
		return errors.New("invalid supervisor credentials or PIN")
	}

	s.pinMu.Lock()
	delete(s.pinAttempts, lockKey)
	s.pinMu.Unlock()

	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		var locID, orderCashierID uuid.UUID
		var status, receiptNo string
		var grandTotal decimal.Decimal
		if err := tx.QueryRow(ctx, `
			SELECT location_id, cashier_id, status, receipt_number, grand_total
			FROM sales_orders
			WHERE id = $1
			FOR UPDATE
		`, orderID).Scan(&locID, &orderCashierID, &status, &receiptNo, &grandTotal); err != nil {
			return err
		}
		if status != "COMPLETED" {
			return fmt.Errorf("order %s with status %s cannot be returned", receiptNo, status)
		}
		if supervisorID == orderCashierID && strings.ToUpper(supervisorRole) != "OWNER" {
			return ErrSelfApprovalBlocked
		}

		retID := uuid.Must(uuid.NewV7())
		retNum := "RET-" + receiptNo
		if _, err := tx.Exec(ctx, `
			INSERT INTO sales_returns (id, tenant_id, sales_order_id, return_number, supervisor_id, total_refund, restock_condition, reason)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
		`, retID, tenantID, orderID, retNum, supervisorID, grandTotal, restockCondition, strings.TrimSpace(reason)); err != nil {
			return err
		}

		if restockCondition == "RESTOCKABLE" {
			rows, qErr := tx.Query(ctx, `
				SELECT product_id, qty_base, cogs_unit_amount FROM sales_order_items WHERE sales_order_id = $1
			`, orderID)
			if qErr != nil {
				return qErr
			}
			var movements []inventory.MovementInput
			now := time.Now().UTC()
			for rows.Next() {
				var prodID uuid.UUID
				var qtyBase, cogs decimal.Decimal
				if sErr := rows.Scan(&prodID, &qtyBase, &cogs); sErr != nil {
					rows.Close()
					return sErr
				}
				movements = append(movements, inventory.MovementInput{
					LocationID:       locID,
					ProductID:        prodID,
					TxType:           "POS_RETURN",
					RefType:          "SALES_RETURN",
					RefID:            retID,
					RefNumber:        retNum,
					QtyDelta:         qtyBase,
					IncomingUnitCost: cogs,
					Notes:            "Supervisor return " + retNum,
					OccurredAt:       now,
				})
			}
			rows.Close()
			if len(movements) > 0 {
				if _, movErr := s.ledger.RecordMovementsTx(ctx, tx, tenantID, supervisorID, movements); movErr != nil {
					return movErr
				}
			}
		}

		_, err := tx.Exec(ctx, `UPDATE sales_orders SET status = 'RETURNED' WHERE id = $1`, orderID)
		return err
	})
}

func (s *Service) CreateQRISIntent(ctx context.Context, tenantID, locationID uuid.UUID, amount decimal.Decimal) (QRISIntent, error) {
	if !amount.IsPositive() {
		return QRISIntent{}, errors.New("QRIS amount must be > 0")
	}
	id := uuid.Must(uuid.NewV7())
	exp := time.Now().UTC().Add(5 * time.Minute)
	payload := fmt.Sprintf("00020101021226580016ID.STOCKVERA.POS01189360000000000001520454995303360540%d5802ID5909STOCKVERA6007JAKARTA62120508%s6304ABCD",
		amount.Round(0).IntPart(), id.String()[:8])
	intent := QRISIntent{
		ID:          id,
		LocationID:  locationID,
		Amount:      amount.Round(2),
		QRPayload:   payload,
		Status:      "PENDING",
		ExternalRef: "QRIS-" + id.String()[:8],
		ExpiresAt:   exp,
	}
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO qris_intents (id, tenant_id, location_id, amount, qr_payload, status, external_ref, expires_at)
			VALUES ($1, $2, $3, $4, $5, 'PENDING', $6, $7)
		`, intent.ID, tenantID, intent.LocationID, intent.Amount, intent.QRPayload, intent.ExternalRef, intent.ExpiresAt)
		return err
	})
	return intent, err
}

func (s *Service) IsDemoTenant(ctx context.Context, tenantID uuid.UUID) bool {
	var isDemo bool
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `SELECT COALESCE(is_demo, FALSE) FROM tenants WHERE id = $1`, tenantID).Scan(&isDemo)
	})
	return isDemo
}

func (s *Service) SimulateQRISPaid(ctx context.Context, tenantID, intentID uuid.UUID) (QRISIntent, error) {
	now := time.Now().UTC()
	var intent QRISIntent
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			UPDATE qris_intents
			SET status = 'PAID', paid_at = $1
			WHERE id = $2
			RETURNING id, location_id, amount, qr_payload, status, external_ref, expires_at, paid_at
		`, now, intentID).Scan(
			&intent.ID, &intent.LocationID, &intent.Amount, &intent.QRPayload,
			&intent.Status, &intent.ExternalRef, &intent.ExpiresAt, &intent.PaidAt,
		)
	})
	if err != nil {
		return QRISIntent{}, err
	}

	s.qrisMu.Lock()
	subs := append([]chan QRISIntent(nil), s.qrisSubs[intentID]...)
	s.qrisMu.Unlock()
	for _, ch := range subs {
		select {
		case ch <- intent:
		default:
		}
	}
	return intent, nil
}

func (s *Service) SubscribeQRIS(intentID uuid.UUID) (chan QRISIntent, func()) {
	ch := make(chan QRISIntent, 4)
	s.qrisMu.Lock()
	s.qrisSubs[intentID] = append(s.qrisSubs[intentID], ch)
	s.qrisMu.Unlock()

	cleanup := func() {
		s.qrisMu.Lock()
		list := s.qrisSubs[intentID]
		for i, c := range list {
			if c == ch {
				s.qrisSubs[intentID] = append(list[:i], list[i+1:]...)
				break
			}
		}
		if len(s.qrisSubs[intentID]) == 0 {
			delete(s.qrisSubs, intentID)
		}
		s.qrisMu.Unlock()
		close(ch)
	}
	return ch, cleanup
}
