package integration

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples integration handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	svc              *Service
	dispatcher       *Dispatcher
	extractPrincipal PrincipalExtractor
}

func NewHandler(svc *Service, dispatcher *Dispatcher, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, dispatcher: dispatcher, extractPrincipal: extractPrincipal}
}

func (h *Handler) ListAPIKeys(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListAPIKeys(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "API_KEYS_QUERY_FAILED", "Failed to load API keys", "Gagal memuat API key", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) CreateAPIKey(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		Name   string   `json:"name"`
		Scopes []string `json:"scopes"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	created, err := h.svc.CreateAPIKey(r.Context(), tenantID, req.Name, req.Scopes)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "API_KEY_CREATE_FAILED", "Failed to create API key", "Gagal membuat API key", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, created)
}

func (h *Handler) RevokeAPIKey(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	keyID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid API key ID", "ID API key tidak valid", err.Error(), err.Error())
		return
	}
	if err := h.svc.RevokeAPIKey(r.Context(), tenantID, keyID); err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "API_KEY_NOT_FOUND", "API key not found", "API key tidak ditemukan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"revoked": true})
}

func (h *Handler) ListWebhooks(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListWebhooks(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "WEBHOOKS_QUERY_FAILED", "Failed to load webhooks", "Gagal memuat webhook", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) CreateWebhook(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		URL        string   `json:"url"`
		EventTypes []string `json:"event_types"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	created, err := h.svc.CreateWebhook(r.Context(), tenantID, req.URL, req.EventTypes)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "WEBHOOK_CREATE_FAILED", "Failed to register webhook", "Gagal mendaftarkan webhook", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, created)
}

func (h *Handler) DeleteWebhook(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	epID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid webhook ID", "ID webhook tidak valid", err.Error(), err.Error())
		return
	}
	if err := h.svc.DeleteWebhook(r.Context(), tenantID, epID); err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "WEBHOOK_NOT_FOUND", "Webhook not found", "Webhook tidak ditemukan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"deleted": true})
}

func (h *Handler) ListDeliveries(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, err := h.svc.ListDeliveries(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "DELIVERIES_QUERY_FAILED", "Failed to load deliveries", "Gagal memuat riwayat webhook", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) SendTestWebhook(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	eventID, err := h.svc.EnqueueTestEvent(r.Context(), tenantID, h.dispatcher)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "TEST_WEBHOOK_FAILED", "Failed to dispatch test webhook", "Gagal mengirim webhook uji", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]string{"event_id": eventID.String(), "status": "dispatched"})
}

func (h *Handler) authenticatePublicRequest(w http.ResponseWriter, r *http.Request, requiredScope string) (uuid.UUID, bool) {
	rawKey := r.Header.Get("X-API-Key")
	tenantID, scopes, err := h.svc.AuthenticateAPIKey(r.Context(), rawKey)
	if err != nil {
		if errors.Is(err, ErrPublicAPIDisabled) {
			httpjson.WriteProblem(w, r, http.StatusForbidden, "PUBLIC_API_DISABLED", "Public API upgrade required", "Perlu upgrade untuk Public API", "Public API is not enabled for this workspace.", "Public API belum aktif untuk workspace ini.")
			return uuid.Nil, false
		}
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_API_KEY", "Invalid or revoked API key", "API key tidak valid atau dicabut", "Invalid or revoked API key.", "API key tidak valid atau telah dicabut.")
		return uuid.Nil, false
	}
	if requiredScope != "" && !slices.Contains(scopes, requiredScope) {
		httpjson.WriteProblem(w, r, http.StatusForbidden, "INSUFFICIENT_SCOPE", "Insufficient API key scope", "Cakupan API key tidak mencukupi", "This API key lacks the required scope: "+requiredScope, "API key ini tidak memiliki izin scope: "+requiredScope)
		return uuid.Nil, false
	}
	return tenantID, true
}

func (h *Handler) PublicListProducts(w http.ResponseWriter, r *http.Request) {
	tenantID, ok := h.authenticatePublicRequest(w, r, "catalog:read")
	if !ok {
		return
	}
	items, err := h.svc.PublicListProducts(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PUBLIC_PRODUCTS_FAILED", "Failed to list products", "Gagal memuat produk", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) PublicListBalances(w http.ResponseWriter, r *http.Request) {
	tenantID, ok := h.authenticatePublicRequest(w, r, "inventory:read")
	if !ok {
		return
	}
	items, err := h.svc.PublicListBalances(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PUBLIC_BALANCES_FAILED", "Failed to list balances", "Gagal memuat saldo stok", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (h *Handler) ListChannels(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	conns, logs, err := h.svc.ListChannels(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "CHANNELS_QUERY_FAILED", "Failed to load channels", "Gagal memuat kanal marketplace", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{"connections": conns, "logs": logs})
}

func (h *Handler) ConnectChannel(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		ChannelCode    string    `json:"channel_code"`
		ShopName       string    `json:"shop_name"`
		ShopExternalID string    `json:"shop_external_id"`
		SyncLocationID uuid.UUID `json:"sync_location_id"`
		BufferQty      string    `json:"buffer_qty"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	buf := decimal.Zero
	if strings.TrimSpace(req.BufferQty) != "" {
		var err error
		buf, err = decimal.NewFromString(strings.TrimSpace(req.BufferQty))
		if err != nil {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_QTY", "Invalid buffer_qty", "Buffer stok tidak valid", err.Error(), err.Error())
			return
		}
	}
	id, err := h.svc.ConnectChannel(r.Context(), tenantID, req.SyncLocationID, req.ChannelCode, req.ShopName, req.ShopExternalID, buf)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "CHANNEL_CONNECT_FAILED", "Failed to connect channel", "Gagal menghubungkan marketplace", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, map[string]string{"id": id.String()})
}

func (h *Handler) AddChannelMapping(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	connID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid connection ID", "ID kanal tidak valid", err.Error(), err.Error())
		return
	}
	var req struct {
		ProductID      uuid.UUID `json:"product_id"`
		ExternalItemID string    `json:"external_item_id"`
		ExternalSKU    string    `json:"external_sku"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	mid, err := h.svc.AddChannelMapping(r.Context(), tenantID, connID, req.ProductID, req.ExternalItemID, req.ExternalSKU)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "MAPPING_FAILED", "Failed to map SKU", "Gagal memetakan SKU", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, map[string]string{"id": mid.String()})
}

func (h *Handler) SyncChannelStock(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	connID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid connection ID", "ID kanal tidak valid", err.Error(), err.Error())
		return
	}
	logRow, err := h.svc.SyncChannelStock(r.Context(), tenantID, connID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "CHANNEL_SYNC_FAILED", "Failed to sync channel stock", "Gagal sinkron stok kanal", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, logRow)
}
