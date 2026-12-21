package inventory

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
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

// RoleExtractor returns the authenticated user's role code.
type RoleExtractor func(ctx context.Context) string

// Handler serves stock balances, immutable stock ledger, and inventory movement endpoints.
type Handler struct {
	pool             *pgxpool.Pool
	ledger           *LedgerService
	extractPrincipal PrincipalExtractor
	extractRole      RoleExtractor
}

// NewHandler initializes an inventory Handler.
func NewHandler(pool *pgxpool.Pool, ledger *LedgerService, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{pool: pool, ledger: ledger, extractPrincipal: extractPrincipal}
}

func (h *Handler) SetRoleExtractor(fn RoleExtractor) {
	h.extractRole = fn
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

// ListBalances handles GET /v1/inventory/balances with search, location filter, sorting, and pagination.
func (h *Handler) ListBalances(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	q := r.URL.Query()
	search := strings.TrimSpace(q.Get("q"))
	locFilter := strings.TrimSpace(q.Get("location_id"))
	sortByRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_by")))
	sortDirRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_dir")))

	orderExpr := "l.code ASC, p.sku ASC"
	dir := "ASC"
	if sortDirRaw == "desc" {
		dir = "DESC"
	}
	switch sortByRaw {
	case "sku":
		orderExpr = fmt.Sprintf("p.sku %s, l.code ASC", dir)
	case "product_name":
		orderExpr = fmt.Sprintf("p.name %s, l.code ASC", dir)
	case "location_code":
		orderExpr = fmt.Sprintf("l.code %s, p.sku ASC", dir)
	case "qty_on_hand":
		orderExpr = fmt.Sprintf("sb.qty_on_hand %s, p.sku ASC", dir)
	case "avg_cost":
		orderExpr = fmt.Sprintf("sb.avg_cost %s, p.sku ASC", dir)
	case "valuation":
		orderExpr = fmt.Sprintf("ROUND(sb.qty_on_hand * sb.avg_cost, 2) %s, p.sku ASC", dir)
	}

	rawPage := strings.TrimSpace(q.Get("page"))
	rawPageSize := strings.TrimSpace(q.Get("page_size"))
	page := 1
	if p, err := strconv.Atoi(rawPage); err == nil && p > 0 {
		page = p
	}
	pageSize := 200
	if rawPage != "" || rawPageSize != "" {
		pageSize = 25
		if ps, err := strconv.Atoi(rawPageSize); err == nil && ps > 0 {
			pageSize = ps
		}
		if pageSize > 200 {
			pageSize = 200
		}
	}
	offset := (page - 1) * pageSize

	var items []balanceView
	totalValuation := decimal.Zero
	total := 0

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		query := fmt.Sprintf(`
			SELECT sb.location_id, l.code, l.name, sb.product_id, p.sku, p.name, p.base_uom_code,
			       sb.qty_on_hand, sb.qty_in_transit, sb.avg_cost, sb.reorder_point,
			       COUNT(*) OVER() AS total_count,
			       COALESCE(SUM(ROUND(sb.qty_on_hand * sb.avg_cost, 2)) OVER(), 0) AS all_valuation
			FROM stock_balances sb
			JOIN locations l ON l.id = sb.location_id
			JOIN products p ON p.id = sb.product_id
			WHERE ($1 = '' OR sb.location_id::text = $1)
			  AND ($2 = '' OR p.sku ILIKE '%%' || $2 || '%%' OR p.name ILIKE '%%' || $2 || '%%' OR l.code ILIKE '%%' || $2 || '%%')
			ORDER BY %s
			LIMIT $3 OFFSET $4
		`, orderExpr)

		rows, qErr := tx.Query(r.Context(), query, locFilter, search, pageSize, offset)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it balanceView
			var totalCount int
			var allVal decimal.Decimal
			if sErr := rows.Scan(
				&it.LocationID, &it.LocationCode, &it.LocationName,
				&it.ProductID, &it.SKU, &it.ProductName, &it.BaseUomCode,
				&it.QtyOnHand, &it.QtyInTransit, &it.AvgCost, &it.ReorderPoint,
				&totalCount, &allVal,
			); sErr != nil {
				return sErr
			}
			it.Valuation = it.QtyOnHand.Mul(it.AvgCost).Round(2)
			total = totalCount
			totalValuation = allVal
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
	if h.extractRole != nil && h.extractRole(r.Context()) == "CASHIER" {
		totalValuation = decimal.Zero
		for i := range items {
			items[i].AvgCost = decimal.Zero
			items[i].Valuation = decimal.Zero
		}
	}
	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"items":           items,
		"total_valuation": totalValuation.Round(2),
		"total":           total,
		"page":            page,
		"page_size":       pageSize,
		"total_pages":     totalPages,
	})
}

// ListLedger handles GET /v1/inventory/ledger?tx_type=&location_id=&q=&sort_by=&sort_dir=&page=&page_size=.
func (h *Handler) ListLedger(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	q := r.URL.Query()
	txType := strings.ToUpper(strings.TrimSpace(q.Get("tx_type")))
	locFilter := strings.TrimSpace(q.Get("location_id"))
	search := strings.TrimSpace(q.Get("q"))
	sortByRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_by")))
	sortDirRaw := strings.ToLower(strings.TrimSpace(q.Get("sort_dir")))

	orderCol := "sl.occurred_at"
	orderDir := "DESC"
	switch sortByRaw {
	case "sku":
		orderCol = "p.sku"
	case "tx_type":
		orderCol = "sl.tx_type"
	case "qty_delta":
		orderCol = "sl.qty_delta"
	case "unit_cost":
		orderCol = "sl.unit_cost"
	case "occurred_at":
		orderCol = "sl.occurred_at"
	}
	if sortDirRaw == "asc" {
		orderDir = "ASC"
	} else if sortDirRaw == "desc" {
		orderDir = "DESC"
	}

	rawPage := strings.TrimSpace(q.Get("page"))
	rawPageSize := strings.TrimSpace(q.Get("page_size"))
	page := 1
	if p, err := strconv.Atoi(rawPage); err == nil && p > 0 {
		page = p
	}
	pageSize := 200
	if rawPage != "" || rawPageSize != "" {
		pageSize = 25
		if ps, err := strconv.Atoi(rawPageSize); err == nil && ps > 0 {
			pageSize = ps
		}
		if pageSize > 200 {
			pageSize = 200
		}
	}
	offset := (page - 1) * pageSize

	var items []ledgerView
	total := 0

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		query := fmt.Sprintf(`
			SELECT sl.id, sl.location_id, l.name, sl.product_id, p.sku, p.name,
			       sl.tx_type, sl.ref_type, sl.ref_number,
			       sl.qty_delta, sl.qty_before, sl.qty_after, sl.unit_cost, sl.total_cost_delta,
			       COALESCE(sl.notes, ''), sl.occurred_at,
			       COUNT(*) OVER() AS total_count
			FROM stock_ledger sl
			JOIN locations l ON l.id = sl.location_id
			JOIN products p ON p.id = sl.product_id
			WHERE ($1 = '' OR $1 = 'ALL' OR sl.tx_type = $1)
			  AND ($2 = '' OR sl.location_id::text = $2)
			  AND ($3 = '' OR p.sku ILIKE '%%' || $3 || '%%' OR p.name ILIKE '%%' || $3 || '%%' OR sl.ref_number ILIKE '%%' || $3 || '%%' OR COALESCE(sl.notes, '') ILIKE '%%' || $3 || '%%')
			ORDER BY %s %s, sl.created_at DESC
			LIMIT $4 OFFSET $5
		`, orderCol, orderDir)

		rows, qErr := tx.Query(r.Context(), query, txType, locFilter, search, pageSize, offset)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var it ledgerView
			var totalCount int
			if sErr := rows.Scan(
				&it.ID, &it.LocationID, &it.LocationName, &it.ProductID, &it.SKU, &it.ProductName,
				&it.TxType, &it.RefType, &it.RefNumber,
				&it.QtyDelta, &it.QtyBefore, &it.QtyAfter, &it.UnitCost, &it.TotalCostDelta,
				&it.Notes, &it.OccurredAt, &totalCount,
			); sErr != nil {
				return sErr
			}
			total = totalCount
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
	if h.extractRole != nil && h.extractRole(r.Context()) == "CASHIER" {
		for i := range items {
			items[i].UnitCost = decimal.Zero
			items[i].TotalCostDelta = decimal.Zero
		}
	}
	totalPages := 1
	if total > 0 {
		totalPages = (total + pageSize - 1) / pageSize
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"items":       items,
		"total":       total,
		"page":        page,
		"page_size":   pageSize,
		"total_pages": totalPages,
	})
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
