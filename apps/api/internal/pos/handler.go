package pos

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples POS HTTP handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler exposes Phase 3 Offline-First POS API endpoints.
type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
}

// NewHandler creates a POS HTTP Handler.
func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func (h *Handler) ListRegisters(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListRegisters(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "REGISTERS_QUERY_FAILED", "Failed to load registers", "Gagal memuat mesin kasir", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) CreateRegister(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		LocationID uuid.UUID `json:"location_id"`
		Code       string    `json:"code"`
		Name       string    `json:"name"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	reg, quotaErr, err := h.svc.CreateRegister(r.Context(), tenantID, req.LocationID, req.Code, req.Name)
	if quotaErr {
		httpjson.WriteProblem(w, r, http.StatusPaymentRequired, "REGISTER_QUOTA_EXCEEDED", "Register limit reached", "Batas mesin kasir tercapai", "Upgrade plan to add more POS registers.", "Upgrade paket untuk menambah terminal kasir.")
		return
	}
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "REGISTER_CREATE_FAILED", "Failed to create register", "Gagal membuat terminal kasir", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, reg)
}

func (h *Handler) GetActiveShift(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	regID, err := uuid.Parse(r.URL.Query().Get("register_id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "register_id required", "register_id wajib diisi", err.Error(), err.Error())
		return
	}
	shift, err := h.svc.GetActiveShift(r.Context(), tenantID, regID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SHIFT_QUERY_FAILED", "Failed to check active shift", "Gagal memeriksa shift aktif", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"shift": shift})
}

func (h *Handler) OpenShift(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		ID          uuid.UUID `json:"id"`
		LocationID  uuid.UUID `json:"location_id"`
		RegisterID  uuid.UUID `json:"register_id"`
		OpeningCash string    `json:"opening_cash"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	openCash := decimal.Zero
	if strings.TrimSpace(req.OpeningCash) != "" {
		var err error
		openCash, err = decimal.NewFromString(strings.TrimSpace(req.OpeningCash))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_AMOUNT", "Invalid opening_cash", "Modal kas awal tidak valid", err.Error(), err.Error())
			return
		}
	}
	sh, err := h.svc.OpenShift(r.Context(), tenantID, userID, req.ID, req.LocationID, req.RegisterID, openCash)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "SHIFT_OPEN_FAILED", "Failed to open shift", "Gagal membuka shift", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, sh)
}

func (h *Handler) RecordCashMovement(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	shiftID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid shift ID", "ID shift tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		MovementType string `json:"movement_type"`
		Amount       string `json:"amount"`
		Reason       string `json:"reason"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_AMOUNT", "Invalid cash movement amount", "Nominal kas tidak valid", err.Error(), err.Error())
		return
	}
	sh, err := h.svc.RecordCashMovement(r.Context(), tenantID, shiftID, req.MovementType, amt, req.Reason)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "CASH_MOVEMENT_FAILED", "Cash movement failed", "Mutasi kas shift gagal", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, sh)
}

func (h *Handler) CloseShift(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	shiftID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid shift ID", "ID shift tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		ActualCashCounted string `json:"actual_cash_counted"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	actualCash, err := decimal.NewFromString(strings.TrimSpace(req.ActualCashCounted))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_AMOUNT", "Invalid actual_cash_counted", "Nominal hitung fisik tidak valid", err.Error(), err.Error())
		return
	}
	sh, err := h.svc.CloseShift(r.Context(), tenantID, shiftID, actualCash)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "SHIFT_CLOSE_FAILED", "Failed to close shift", "Gagal menutup shift", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, sh)
}

func (h *Handler) SyncPull(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	locID, err := uuid.Parse(r.URL.Query().Get("location_id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_LOCATION", "location_id query param required", "location_id wajib diisi", err.Error(), err.Error())
		return
	}
	var sinceSeq int64
	if rawSeq := r.URL.Query().Get("since_seq"); rawSeq != "" {
		sinceSeq, _ = strconv.ParseInt(rawSeq, 10, 64)
	}
	res, err := h.svc.SyncPull(r.Context(), tenantID, locID, sinceSeq)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SYNC_PULL_FAILED", "Failed to pull POS sync delta", "Gagal menarik data sinkronisasi POS", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, res)
}

func (h *Handler) SyncPush(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		Orders []PushOrderInput `json:"orders"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON payload", "Payload JSON tidak valid", err.Error(), err.Error())
		return
	}
	results, err := h.svc.SyncPush(r.Context(), tenantID, userID, req.Orders)
	if err != nil {
		var insuff *inventory.InsufficientStockError
		if errors.As(err, &insuff) {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INSUFFICIENT_STOCK", "Insufficient stock", "Stok tidak mencukupi", insuff.Error(), insuff.Error())
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "SYNC_PUSH_FAILED", "Failed to commit POS order", "Gagal menyimpan transaksi POS", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"results": results})
}

func (h *Handler) ListOrders(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListRecentOrders(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "ORDERS_QUERY_FAILED", "Failed to load orders", "Gagal memuat transaksi", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) SetSupervisorPIN(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		PIN string `json:"pin"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	if err := h.svc.SetSupervisorPIN(r.Context(), tenantID, userID, req.PIN); err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "PIN_UPDATE_FAILED", "Failed to set supervisor PIN", "Gagal mengatur PIN supervisor", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"updated": true})
}

func (h *Handler) ReturnOrder(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	orderID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid order ID", "ID transaksi tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		SupervisorEmail  string `json:"supervisor_email"`
		SupervisorPIN    string `json:"supervisor_pin"`
		RestockCondition string `json:"restock_condition"`
		Reason           string `json:"reason"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	if err := h.svc.ReturnOrder(r.Context(), tenantID, orderID, req.SupervisorEmail, req.SupervisorPIN, req.RestockCondition, req.Reason); err != nil {
		httpjson.WriteProblem(w, r, http.StatusForbidden, "RETURN_REJECTED", "Order return rejected", "Retur transaksi ditolak", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"returned": true})
}

func (h *Handler) CreateQRISIntent(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		LocationID uuid.UUID `json:"location_id"`
		Amount     string    `json:"amount"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	amt, err := decimal.NewFromString(strings.TrimSpace(req.Amount))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_AMOUNT", "Invalid QRIS amount", "Nominal QRIS tidak valid", err.Error(), err.Error())
		return
	}
	intent, err := h.svc.CreateQRISIntent(r.Context(), tenantID, req.LocationID, amt)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "QRIS_CREATE_FAILED", "Failed to create QRIS", "Gagal membuat kode QRIS", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, intent)
}

func (h *Handler) SimulateQRISPaid(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	intentID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid QRIS ID", "ID QRIS tidak valid", err.Error(), err.Error())
		return
	}
	intent, err := h.svc.SimulateQRISPaid(r.Context(), tenantID, intentID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "QRIS_NOT_FOUND", "QRIS intent not found", "QRIS tidak ditemukan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, intent)
}

func (h *Handler) QRISStream(w http.ResponseWriter, r *http.Request) {
	intentID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid QRIS ID", "ID QRIS tidak valid", err.Error(), err.Error())
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ch, cleanup := h.svc.SubscribeQRIS(intentID)
	defer cleanup()

	_, _ = fmt.Fprintf(w, "event: connected\ndata: {\"intent_id\":%q}\n\n", intentID.String())
	flusher.Flush()

	select {
	case paid := <-ch:
		data, _ := json.Marshal(paid)
		_, _ = fmt.Fprintf(w, "event: paid\ndata: %s\n\n", data)
		flusher.Flush()
	case <-time.After(30 * time.Second):
		_, _ = fmt.Fprintf(w, "event: timeout\ndata: {}\n\n")
		flusher.Flush()
	case <-r.Context().Done():
	}
}
