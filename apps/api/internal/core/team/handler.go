package team

import (
	"context"
	"errors"
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor decouples team handlers from middleware cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// RoleExtractor returns the authenticated user's role code.
type RoleExtractor func(ctx context.Context) string

type Handler struct {
	svc              *Service
	extractPrincipal PrincipalExtractor
	extractRole      RoleExtractor
}

func NewHandler(svc *Service, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{svc: svc, extractPrincipal: extractPrincipal}
}

func (h *Handler) SetRoleExtractor(fn RoleExtractor) {
	h.extractRole = fn
}

func (h *Handler) ListUsers(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	items, planCode, maxStaff, err := h.svc.ListUsers(r.Context(), tenantID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "TEAM_QUERY_FAILED", "Failed to load team members", "Gagal memuat anggota tim", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, map[string]any{
		"items":     items,
		"plan_code": planCode,
		"max_staff": maxStaff,
	})
}

func (h *Handler) CreateUser(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	var req CreateMemberInput
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", "Check staff fields.", "Periksa field data staf.")
		return
	}
	if h.extractRole != nil {
		req.ActorRole = h.extractRole(r.Context())
	}
	created, err := h.svc.CreateUser(r.Context(), tenantID, req)
	if err != nil {
		if errors.Is(err, ErrRoleHierarchyViolation) {
			httpjson.WriteProblem(w, r, http.StatusForbidden, "FORBIDDEN_ROLE", "Insufficient role rank", "Hierarki peran tidak mencukupi", err.Error(), "Anda tidak dapat membuat akun dengan peran setara atau di atas Anda.")
			return
		}
		if errors.Is(err, ErrStaffQuotaReached) {
			httpjson.WriteProblem(w, r, http.StatusPaymentRequired, "STAFF_QUOTA_REACHED", "Staff limit reached", "Batas staf tercapai", err.Error(), "Batas akun staf untuk workspace ini telah tercapai.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "TEAM_CREATE_FAILED", "Failed to create team member", "Gagal menambah staf", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusCreated, created)
}

func (h *Handler) UpdateUser(w http.ResponseWriter, r *http.Request) {
	actorID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	targetID, err := uuid.Parse(chi.URLParam(r, "id"))
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_ID", "Invalid user ID", "ID pengguna tidak valid", "Provide a valid UUID.", "Masukkan UUID pengguna yang valid.")
		return
	}
	var req struct {
		RoleCode string `json:"role_code"`
		IsActive bool   `json:"is_active"`
	}
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", "Check update fields.", "Periksa field pembaruan.")
		return
	}
	updated, err := h.svc.UpdateUser(r.Context(), tenantID, actorID, targetID, req.RoleCode, req.IsActive)
	if err != nil {
		if errors.Is(err, ErrRoleHierarchyViolation) {
			httpjson.WriteProblem(w, r, http.StatusForbidden, "FORBIDDEN_ROLE", "Insufficient role rank", "Hierarki peran tidak mencukupi", err.Error(), "Anda tidak dapat mengubah akun atau peran setara/di atas peran Anda.")
			return
		}
		if errors.Is(err, ErrLastOwnerBlocked) {
			httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "LAST_OWNER_REQUIRED", "Active OWNER required", "Minimal satu OWNER aktif", err.Error(), "Workspace harus menyisakan minimal satu akun OWNER aktif.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "TEAM_UPDATE_FAILED", "Failed to update team member", "Gagal memperbarui staf", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, updated)
}
