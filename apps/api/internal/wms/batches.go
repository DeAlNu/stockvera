package wms

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type BatchView struct {
	ID           uuid.UUID       `json:"id"`
	LocationID   uuid.UUID       `json:"location_id"`
	LocationCode string          `json:"location_code"`
	LocationName string          `json:"location_name"`
	ProductID    uuid.UUID       `json:"product_id"`
	SKU          string          `json:"sku"`
	ProductName  string          `json:"product_name"`
	BaseUomCode  string          `json:"base_uom_code"`
	BatchNumber  string          `json:"batch_number"`
	ExpiryDate   string          `json:"expiry_date"`
	DaysToExpiry int             `json:"days_to_expiry"`
	AlertLevel   string          `json:"alert_level"`
	QtyRemaining decimal.Decimal `json:"qty_remaining"`
	UnitCost     decimal.Decimal `json:"unit_cost"`
	ReceivedAt   time.Time       `json:"received_at"`
}

type ReceiveBatchInput struct {
	LocationID  uuid.UUID       `json:"location_id"`
	ProductID   uuid.UUID       `json:"product_id"`
	BatchNumber string          `json:"batch_number"`
	ExpiryDate  string          `json:"expiry_date"`
	QtyBase     decimal.Decimal `json:"qty_base"`
	UnitCost    decimal.Decimal `json:"unit_cost"`
}

func classifyExpiry(expiry time.Time, now time.Time) (int, string) {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	expDay := time.Date(expiry.Year(), expiry.Month(), expiry.Day(), 0, 0, 0, 0, time.UTC)
	days := int(expDay.Sub(today).Hours() / 24)
	switch {
	case days < 0:
		return days, "EXPIRED"
	case days <= 7:
		return days, "CRITICAL_7D"
	case days <= 30:
		return days, "NEAR_30D"
	default:
		return days, "OK"
	}
}

// ListBatches returns active inventory lots ordered strictly earliest-expiry-first (FEFO).
func (s *Service) ListBatches(ctx context.Context, tenantID uuid.UUID) ([]BatchView, error) {
	var items []BatchView
	now := time.Now().UTC()

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT ib.id, ib.location_id, l.code, l.name, ib.product_id, p.sku, p.name, p.base_uom_code,
			       ib.batch_number, ib.expiry_date, ib.qty_remaining, ib.unit_cost, ib.received_at
			FROM inventory_batches ib
			JOIN locations l ON l.id = ib.location_id
			JOIN products p ON p.id = ib.product_id
			WHERE ib.tenant_id = $1 AND ib.qty_remaining > 0
			ORDER BY ib.expiry_date ASC, ib.received_at ASC
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var b BatchView
			var exp time.Time
			if err := rows.Scan(
				&b.ID, &b.LocationID, &b.LocationCode, &b.LocationName,
				&b.ProductID, &b.SKU, &b.ProductName, &b.BaseUomCode,
				&b.BatchNumber, &exp, &b.QtyRemaining, &b.UnitCost, &b.ReceivedAt,
			); err != nil {
				return err
			}
			b.ExpiryDate = exp.Format("2006-01-02")
			b.DaysToExpiry, b.AlertLevel = classifyExpiry(exp, now)
			items = append(items, b)
		}
		return rows.Err()
	})
	return items, err
}

// ReceiveBatch creates/updates a tracked expiry batch and posts GRN_IN into stock_ledger.
func (s *Service) ReceiveBatch(ctx context.Context, tenantID, actorID uuid.UUID, in ReceiveBatchInput) (BatchView, error) {
	batchNo := strings.TrimSpace(in.BatchNumber)
	if batchNo == "" || in.QtyBase.LessThanOrEqual(decimal.Zero) || in.UnitCost.IsNegative() {
		return BatchView{}, errors.New("batch_number, positive qty_base, and non-negative unit_cost are required")
	}
	expDate, err := time.Parse("2006-01-02", strings.TrimSpace(in.ExpiryDate))
	if err != nil {
		return BatchView{}, fmt.Errorf("invalid expiry_date YYYY-MM-DD: %w", err)
	}

	batchID := uuid.Must(uuid.NewV7())
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `
			INSERT INTO inventory_batches (id, tenant_id, location_id, product_id, batch_number, expiry_date, qty_remaining, unit_cost)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
			ON CONFLICT (tenant_id, location_id, product_id, batch_number) DO UPDATE
			SET qty_remaining = inventory_batches.qty_remaining + EXCLUDED.qty_remaining,
			    expiry_date = EXCLUDED.expiry_date,
			    unit_cost = EXCLUDED.unit_cost
			RETURNING id
		`, batchID, tenantID, in.LocationID, in.ProductID, batchNo, expDate, in.QtyBase.Round(4), in.UnitCost.Round(4)).Scan(&batchID); err != nil {
			return err
		}

		_, movErr := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, []inventory.MovementInput{
			{
				LocationID:       in.LocationID,
				ProductID:        in.ProductID,
				TxType:           "GRN_IN",
				RefType:          "BATCH_RECEIPT",
				RefID:            batchID,
				RefNumber:        batchNo,
				QtyDelta:         in.QtyBase.Round(4),
				IncomingUnitCost: in.UnitCost.Round(4),
				Notes:            "FEFO batch receipt " + batchNo + " exp " + expDate.Format("2006-01-02"),
			},
		})
		return movErr
	})
	if err != nil {
		return BatchView{}, err
	}

	list, err := s.ListBatches(ctx, tenantID)
	if err != nil {
		return BatchView{}, err
	}
	for _, b := range list {
		if b.ID == batchID {
			return b, nil
		}
	}
	return BatchView{}, errors.New("created batch not found")
}

// ConsumeBatchFEFO deducts stock from earliest-expiring lots first and records MANUAL_ADJ via LedgerService.
func (s *Service) ConsumeBatchFEFO(ctx context.Context, tenantID, actorID, locationID, productID uuid.UUID, qtyBase decimal.Decimal, reason string) ([]string, error) {
	if qtyBase.LessThanOrEqual(decimal.Zero) {
		return nil, errors.New("qty_base must be positive")
	}
	var consumedBatches []string

	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, batch_number, qty_remaining
			FROM inventory_batches
			WHERE tenant_id = $1 AND location_id = $2 AND product_id = $3 AND qty_remaining > 0
			ORDER BY expiry_date ASC, received_at ASC
			FOR UPDATE
		`, tenantID, locationID, productID)
		if err != nil {
			return err
		}
		type lot struct {
			id      uuid.UUID
			number  string
			rem     decimal.Decimal
		}
		var lots []lot
		for rows.Next() {
			var l lot
			if sErr := rows.Scan(&l.id, &l.number, &l.rem); sErr != nil {
				rows.Close()
				return sErr
			}
			lots = append(lots, l)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		need := qtyBase.Round(4)
		for _, l := range lots {
			if need.LessThanOrEqual(decimal.Zero) {
				break
			}
			take := need
			if l.rem.LessThan(take) {
				take = l.rem
			}
			if _, uErr := tx.Exec(ctx, `
				UPDATE inventory_batches SET qty_remaining = qty_remaining - $2 WHERE id = $1
			`, l.id, take); uErr != nil {
				return uErr
			}
			consumedBatches = append(consumedBatches, fmt.Sprintf("%s (-%s)", l.number, take.StringFixed(2)))
			need = need.Sub(take).Round(4)
		}
		if need.GreaterThan(decimal.Zero) {
			return fmt.Errorf("insufficient active batch stock: short by %s", need.StringFixed(4))
		}

		note := strings.TrimSpace(reason)
		if note == "" {
			note = "FEFO consumption"
		}
		note = note + ": " + strings.Join(consumedBatches, ", ")

		_, movErr := s.ledger.RecordMovementsTx(ctx, tx, tenantID, actorID, []inventory.MovementInput{
			{
				LocationID: locationID,
				ProductID:  productID,
				TxType:     "MANUAL_ADJ",
				RefType:    "FEFO_CONSUME",
				RefID:      uuid.Must(uuid.NewV7()),
				RefNumber:  "FEFO-" + time.Now().UTC().Format("20060102"),
				QtyDelta:   qtyBase.Round(4).Neg(),
				Notes:      note,
			},
		})
		return movErr
	})
	return consumedBatches, err
}
