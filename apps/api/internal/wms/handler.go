package wms

import (
	"context"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples WMS HTTP handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler exposes REST endpoints for Phase 2 WMS workflows.
type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
}

// NewHandler creates a WMS HTTP Handler.
func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func (h *Handler) ListSuppliers(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListSuppliers(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SUPPLIER_QUERY_FAILED", "Failed to load suppliers", "Gagal memuat pemasok", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) CreateSupplier(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		Code            string `json:"code"`
		Name            string `json:"name"`
		Phone           string `json:"phone"`
		PaymentTermDays int    `json:"payment_term_days"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	sup, err := h.svc.CreateSupplier(r.Context(), tenantID, req.Code, req.Name, req.Phone, req.PaymentTermDays)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "SUPPLIER_CREATE_FAILED", "Failed to create supplier", "Gagal membuat pemasok", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, sup)
}

func (h *Handler) ListPOs(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListPOs(r.Context(), tenantID, nil)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PO_QUERY_FAILED", "Failed to load purchase orders", "Gagal memuat PO", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) CreatePO(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		PONumber       string    `json:"po_number"`
		SupplierID     uuid.UUID `json:"supplier_id"`
		DestLocationID uuid.UUID `json:"dest_location_id"`
		Items          []struct {
			ProductID    uuid.UUID `json:"product_id"`
			ProductUomID uuid.UUID `json:"product_uom_id"`
			QtyOrdered   string    `json:"qty_ordered"`
			UnitCost     string    `json:"unit_cost"`
		} `json:"items"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	items := make([]POItemInput, 0, len(req.Items))
	for _, it := range req.Items {
		qty, err := decimal.NewFromString(strings.TrimSpace(it.QtyOrdered))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_ordered", "Jumlah pesan tidak valid", err.Error(), err.Error())
			return
		}
		cost, err := decimal.NewFromString(strings.TrimSpace(it.UnitCost))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_COST", "Invalid unit_cost", "Harga beli tidak valid", err.Error(), err.Error())
			return
		}
		items = append(items, POItemInput{ProductID: it.ProductID, ProductUomID: it.ProductUomID, QtyOrdered: qty, UnitCost: cost})
	}
	po, err := h.svc.CreatePO(r.Context(), tenantID, userID, req.SupplierID, req.DestLocationID, req.PONumber, items)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "PO_CREATE_FAILED", "Failed to create PO", "Gagal membuat PO", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, po)
}

func (h *Handler) PostGRN(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	poID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid PO ID", "ID PO tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		GRNNumber  string `json:"grn_number"`
		LandedCost string `json:"landed_cost"`
		Lines      []struct {
			POItemID       uuid.UUID `json:"po_item_id"`
			QtyReceivedDoc string    `json:"qty_received_doc"`
		} `json:"lines"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	landed := decimal.Zero
	if strings.TrimSpace(req.LandedCost) != "" {
		landed, err = decimal.NewFromString(strings.TrimSpace(req.LandedCost))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_LANDED_COST", "Invalid landed_cost", "Biaya kirim tidak valid", err.Error(), err.Error())
			return
		}
	}
	lines := make([]GRNLineInput, 0, len(req.Lines))
	for _, ln := range req.Lines {
		qty, qErr := decimal.NewFromString(strings.TrimSpace(ln.QtyReceivedDoc))
		if qErr != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_received_doc", "Jumlah diterima tidak valid", qErr.Error(), qErr.Error())
			return
		}
		lines = append(lines, GRNLineInput{POItemID: ln.POItemID, QtyReceivedDoc: qty})
	}
	grn, err := h.svc.PostGRN(r.Context(), tenantID, userID, poID, req.GRNNumber, landed, lines)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "GRN_POST_FAILED", "Goods receipt rejected", "Penerimaan barang ditolak", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, grn)
}

func (h *Handler) ListTransfers(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListTransfers(r.Context(), tenantID, nil)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "TRANSFER_QUERY_FAILED", "Failed to load transfers", "Gagal memuat mutasi", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) DispatchTransfer(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		TransferNumber   string    `json:"transfer_number"`
		SourceLocationID uuid.UUID `json:"source_location_id"`
		DestLocationID   uuid.UUID `json:"dest_location_id"`
		Lines            []struct {
			ProductID    uuid.UUID `json:"product_id"`
			ProductUomID uuid.UUID `json:"product_uom_id"`
			QtyDoc       string    `json:"qty_doc"`
		} `json:"lines"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	lines := make([]TransferLineInput, 0, len(req.Lines))
	for _, ln := range req.Lines {
		qty, err := decimal.NewFromString(strings.TrimSpace(ln.QtyDoc))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_doc", "Jumlah kirim tidak valid", err.Error(), err.Error())
			return
		}
		lines = append(lines, TransferLineInput{ProductID: ln.ProductID, ProductUomID: ln.ProductUomID, QtyDoc: qty})
	}
	tr, err := h.svc.DispatchTransfer(r.Context(), tenantID, userID, req.SourceLocationID, req.DestLocationID, req.TransferNumber, lines)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "TRANSFER_DISPATCH_FAILED", "Transfer dispatch failed", "Pengiriman mutasi gagal", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, tr)
}

func (h *Handler) ReceiveTransfer(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	transferID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid transfer ID", "ID mutasi tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		Lines []struct {
			TransferItemID    uuid.UUID `json:"transfer_item_id"`
			QtyReceivedBase   string    `json:"qty_received_base"`
			DiscrepancyReason string    `json:"discrepancy_reason"`
		} `json:"lines"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	lines := make([]TransferReceiveLine, 0, len(req.Lines))
	for _, ln := range req.Lines {
		qty, qErr := decimal.NewFromString(strings.TrimSpace(ln.QtyReceivedBase))
		if qErr != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_received_base", "Jumlah terima tidak valid", qErr.Error(), qErr.Error())
			return
		}
		lines = append(lines, TransferReceiveLine{TransferItemID: ln.TransferItemID, QtyReceivedBase: qty, DiscrepancyReason: ln.DiscrepancyReason})
	}
	tr, err := h.svc.ReceiveTransfer(r.Context(), tenantID, userID, transferID, lines)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "TRANSFER_RECEIVE_FAILED", "Transfer receive failed", "Penerimaan mutasi gagal", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, tr)
}

func (h *Handler) ListOpnames(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListOpnames(r.Context(), tenantID, nil)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "OPNAME_QUERY_FAILED", "Failed to load opnames", "Gagal memuat stock opname", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) StartOpname(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		OpnameNumber string    `json:"opname_number"`
		LocationID   uuid.UUID `json:"location_id"`
		IsBlind      bool      `json:"is_blind"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	op, err := h.svc.StartOpname(r.Context(), tenantID, userID, req.LocationID, req.OpnameNumber, req.IsBlind)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "OPNAME_START_FAILED", "Failed to start opname", "Gagal memulai opname", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, op)
}

func (h *Handler) SubmitOpnameCounts(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	opnameID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid opname ID", "ID opname tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		Counts []struct {
			OpnameItemID   uuid.UUID `json:"opname_item_id"`
			CountedQtyBase string    `json:"counted_qty_base"`
		} `json:"counts"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	counts := make([]OpnameCountInput, 0, len(req.Counts))
	for _, c := range req.Counts {
		qty, qErr := decimal.NewFromString(strings.TrimSpace(c.CountedQtyBase))
		if qErr != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid counted_qty_base", "Jumlah fisik tidak valid", qErr.Error(), qErr.Error())
			return
		}
		counts = append(counts, OpnameCountInput{OpnameItemID: c.OpnameItemID, CountedQtyBase: qty})
	}
	op, err := h.svc.SubmitOpnameCounts(r.Context(), tenantID, opnameID, counts)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "OPNAME_SUBMIT_FAILED", "Failed to submit counts", "Gagal menyimpan hitungan fisik", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, op)
}

func (h *Handler) ApproveOpname(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	opnameID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid opname ID", "ID opname tidak valid", err.Error(), err.Error())
		return
	}
	op, err := h.svc.ApproveOpname(r.Context(), tenantID, userID, opnameID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "OPNAME_APPROVE_FAILED", "Failed to approve opname", "Gagal menyetujui opname", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, op)
}

func (h *Handler) ListReorderAlerts(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListReorderAlerts(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "ALERTS_QUERY_FAILED", "Failed to load reorder alerts", "Gagal memuat peringatan stok", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) SetReorderPoint(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		LocationID   uuid.UUID `json:"location_id"`
		ProductID    uuid.UUID `json:"product_id"`
		ReorderPoint string    `json:"reorder_point"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	rp, err := decimal.NewFromString(strings.TrimSpace(req.ReorderPoint))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid reorder_point", "Batas reorder tidak valid", err.Error(), err.Error())
		return
	}
	if err := h.svc.SetReorderPoint(r.Context(), tenantID, req.LocationID, req.ProductID, rp); err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "REORDER_UPDATE_FAILED", "Failed to update reorder point", "Gagal memperbarui batas reorder", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"updated": true})
}

func (h *Handler) ListBatches(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListBatches(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "BATCHES_QUERY_FAILED", "Failed to load FEFO batches", "Gagal memuat daftar batch FEFO", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) ReceiveBatch(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		LocationID  uuid.UUID `json:"location_id"`
		ProductID   uuid.UUID `json:"product_id"`
		BatchNumber string    `json:"batch_number"`
		ExpiryDate  string    `json:"expiry_date"`
		QtyBase     string    `json:"qty_base"`
		UnitCost    string    `json:"unit_cost"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	qty, err := decimal.NewFromString(strings.TrimSpace(req.QtyBase))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_base", "Jumlah tidak valid", err.Error(), err.Error())
		return
	}
	cost := decimal.Zero
	if strings.TrimSpace(req.UnitCost) != "" {
		cost, err = decimal.NewFromString(strings.TrimSpace(req.UnitCost))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_COST", "Invalid unit_cost", "Harga pokok tidak valid", err.Error(), err.Error())
			return
		}
	}
	batch, err := h.svc.ReceiveBatch(r.Context(), tenantID, userID, ReceiveBatchInput{
		LocationID:  req.LocationID,
		ProductID:   req.ProductID,
		BatchNumber: req.BatchNumber,
		ExpiryDate:  req.ExpiryDate,
		QtyBase:     qty,
		UnitCost:    cost,
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "BATCH_RECEIVE_FAILED", "Failed to receive batch", "Gagal mencatat penerimaan batch", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, batch)
}

func (h *Handler) ConsumeBatchFEFO(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		LocationID uuid.UUID `json:"location_id"`
		ProductID  uuid.UUID `json:"product_id"`
		QtyBase    string    `json:"qty_base"`
		Reason     string    `json:"reason"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	qty, err := decimal.NewFromString(strings.TrimSpace(req.QtyBase))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid qty_base", "Jumlah tidak valid", err.Error(), err.Error())
		return
	}
	consumed, err := h.svc.ConsumeBatchFEFO(r.Context(), tenantID, userID, req.LocationID, req.ProductID, qty, req.Reason)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "FEFO_CONSUME_FAILED", "Failed to consume FEFO batches", "Gagal mengeluarkan batch FEFO", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"consumed_batches": consumed})
}
