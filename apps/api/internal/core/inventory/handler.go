package inventory

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler serves stock balances, immutable stock ledger, and inventory movement endpoints.
type Handler struct {
	pool             *pgxpool.Pool
	ledger           *LedgerService
	extractPrincipal PrincipalExtractor
}

// NewHandler initializes an inventory Handler.
func NewHandler(pool *pgxpool.Pool, ledger *LedgerService, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{pool: pool, ledger: ledger, extractPrincipal: extractPrincipal}
}

type balanceView struct {
	LocationID   uuid.UUID       `json:"location_id"`
	LocationCode string          `json:"location_code"`
	LocationName string          `json:"location_name"`
	ProductID    uuid.UUID       `json:"product_id"`
	SKU          string          `json:"sku"`
	ProductName  string          `json:"product_name"`
	BaseUomCode  string          `json:"base_uom_code"`
	QtyOnHand    decimal.Decimal `json:"qty_on_hand"`
	QtyInTransit decimal.Decimal `json:"qty_in_transit"`
	AvgCost      decimal.Decimal `json:"avg_cost"`
	Valuation    decimal.Decimal `json:"valuation"`
	ReorderPoint decimal.Decimal `json:"reorder_point"`
}

type ledgerView struct {
	ID             uuid.UUID       `json:"id"`
	LocationID     uuid.UUID       `json:"location_id"`
	LocationName   string          `json:"location_name"`
	ProductID      uuid.UUID       `json:"product_id"`
	SKU            string          `json:"sku"`
	ProductName    string          `json:"product_name"`
	TxType         string          `json:"tx_type"`
	RefType        string          `json:"ref_type"`
	RefNumber      string          `json:"ref_number"`
	QtyDelta       decimal.Decimal `json:"qty_delta"`
	QtyBefore      decimal.Decimal `json:"qty_before"`
	QtyAfter       decimal.Decimal `json:"qty_after"`
	UnitCost       decimal.Decimal `json:"unit_cost"`
	TotalCostDelta decimal.Decimal `json:"total_cost_delta"`
	Notes          string          `json:"notes"`
	OccurredAt     time.Time       `json:"occurred_at"`
}

type postMovementReq struct {
	LocationID       uuid.UUID  `json:"location_id"`
	SourceLocationID *uuid.UUID `json:"source_location_id"`
	ProductID        uuid.UUID  `json:"product_id"`
	TxType           string     `json:"tx_type"`
	RefType          string     `json:"ref_type"`
	RefNumber        string     `json:"ref_number"`
	QtyDelta         string     `json:"qty_delta"`
	UnitCost         string     `json:"unit_cost"`
	Notes            string     `json:"notes"`
}

// ListBalances handles GET /v1/inventory/balances.
func (h *Handler) ListBalances(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var items []balanceView
	totalValuation := decimal.Zero

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(r.Context(), `
			SELECT sb.location_id, l.code, l.name, sb.product_id, p.sku, p.name, p.base_uom_code,
			       sb.qty_on_hand, sb.qty_in_transit, sb.avg_cost, sb.reorder_point
			FROM stock_balances sb
			JOIN locations l ON l.id = sb.location_id
			JOIN products p ON p.id = sb.product_id
			ORDER BY l.code ASC, p.sku ASC
		`)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it balanceView
			if sErr := rows.Scan(
				&it.LocationID, &it.LocationCode, &it.LocationName,
				&it.ProductID, &it.SKU, &it.ProductName, &it.BaseUomCode,
				&it.QtyOnHand, &it.QtyInTransit, &it.AvgCost, &it.ReorderPoint,
			); sErr != nil {
				return sErr
			}
			it.Valuation = it.QtyOnHand.Mul(it.AvgCost).Round(2)
			totalValuation = totalValuation.Add(it.Valuation)
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "BALANCES_QUERY_FAILED", "Failed to load stock balances", "Gagal memuat saldo stok", err.Error(), err.Error())
		return
	}
	if items == nil {
		items = []balanceView{}
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"items":           items,
		"total_valuation": totalValuation.Round(2),
	})
}

// ListLedger handles GET /v1/inventory/ledger?tx_type= with newest-first ordering.
func (h *Handler) ListLedger(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	txType := strings.ToUpper(strings.TrimSpace(r.URL.Query().Get("tx_type")))
	var items []ledgerView

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(r.Context(), `
			SELECT sl.id, sl.location_id, l.name, sl.product_id, p.sku, p.name,
			       sl.tx_type, sl.ref_type, sl.ref_number,
			       sl.qty_delta, sl.qty_before, sl.qty_after, sl.unit_cost, sl.total_cost_delta,
			       COALESCE(sl.notes, ''), sl.occurred_at
			FROM stock_ledger sl
			JOIN locations l ON l.id = sl.location_id
			JOIN products p ON p.id = sl.product_id
			WHERE ($1 = '' OR $1 = 'ALL' OR sl.tx_type = $1)
			ORDER BY sl.occurred_at DESC, sl.created_at DESC
			LIMIT 200
		`, txType)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it ledgerView
			if sErr := rows.Scan(
				&it.ID, &it.LocationID, &it.LocationName, &it.ProductID, &it.SKU, &it.ProductName,
				&it.TxType, &it.RefType, &it.RefNumber,
				&it.QtyDelta, &it.QtyBefore, &it.QtyAfter, &it.UnitCost, &it.TotalCostDelta,
				&it.Notes, &it.OccurredAt,
			); sErr != nil {
				return sErr
			}
			items = append(items, it)
		}
		return rows.Err()
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "LEDGER_QUERY_FAILED", "Failed to load stock ledger", "Gagal memuat kartu stok", err.Error(), err.Error())
		return
	}
	if items == nil {
		items = []ledgerView{}
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

// RecordMovement handles POST /v1/inventory/movements through Unified Inventory.LedgerService.
func (h *Handler) RecordMovement(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req postMovementReq
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload", "Payload JSON tidak valid", "Check movement fields.", "Periksa data mutasi stok.")
		return
	}

	qtyDelta, err := decimal.NewFromString(strings.TrimSpace(req.QtyDelta))
	if err != nil || qtyDelta.IsZero() {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid quantity delta", "Jumlah mutasi tidak valid", "qty_delta must be a non-zero decimal.", "qty_delta harus berupa angka desimal tidak nol.")
		return
	}

	unitCost := decimal.Zero
	if strings.TrimSpace(req.UnitCost) != "" {
		unitCost, err = decimal.NewFromString(strings.TrimSpace(req.UnitCost))
		if err != nil || unitCost.IsNegative() {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_UNIT_COST", "Invalid unit cost", "Harga pokok satuan tidak valid", "unit_cost must be >= 0.", "unit_cost harus >= 0.")
			return
		}
	}

	txType := strings.ToUpper(strings.TrimSpace(req.TxType))
	refType := strings.ToUpper(strings.TrimSpace(req.RefType))
	if refType == "" {
		refType = "MANUAL_ENTRY"
	}
	refNumber := strings.TrimSpace(req.RefNumber)
	if refNumber == "" {
		refNumber = "MOV-" + time.Now().UTC().Format("20060102-150405")
	}

	results, err := h.ledger.PostMovements(r.Context(), tenantID, userID, []MovementInput{{
		LocationID:       req.LocationID,
		SourceLocationID: req.SourceLocationID,
		ProductID:        req.ProductID,
		TxType:           txType,
		RefType:          refType,
		RefID:            uuid.Must(uuid.NewV7()),
		RefNumber:        refNumber,
		QtyDelta:         qtyDelta,
		IncomingUnitCost: unitCost,
		Notes:            strings.TrimSpace(req.Notes),
		OccurredAt:       time.Now().UTC(),
	}})
	if err != nil {
		var insuff *InsufficientStockError
		if errors.As(err, &insuff) {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INSUFFICIENT_STOCK",
				"Insufficient stock balance", "Stok tidak mencukupi",
				insuff.Error(),
				"Stok tersedia "+insuff.Available.StringFixed(2)+" tidak mencukupi untuk pengurangan "+insuff.Requested.StringFixed(2)+".")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "MOVEMENT_REJECTED", "Inventory movement rejected", "Mutasi stok ditolak", err.Error(), err.Error())
		return
	}

	httpjson.WriteJSON(w, http.StatusCreated, results[0])
}
