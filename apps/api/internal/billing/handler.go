package billing

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples billing handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
}

func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func (h *Handler) GetOverview(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	ov, err := h.svc.GetOverview(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "BILLING_QUERY_FAILED", "Failed to load billing overview", "Gagal memuat ringkasan paket dan tagihan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, ov)
}

func (h *Handler) ChangePlan(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req struct {
		PlanCode     string `json:"plan_code"`
		BillingCycle string `json:"billing_cycle"`
		Currency     string `json:"currency"`
		Provider     string `json:"provider"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	ov, err := h.svc.ChangePlan(r.Context(), tenantID, userID, req.PlanCode, req.BillingCycle, req.Currency, req.Provider)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "PLAN_CHANGE_FAILED", "Failed to update subscription plan", "Gagal memperbarui paket langganan", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, ov)
}
