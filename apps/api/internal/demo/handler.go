package demo

import (
	"context"
	"net/http"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	seeder           *Seeder
	extractPrincipal PrincipalExtractor
}

func NewHandler(seeder *Seeder, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{seeder: seeder, extractPrincipal: extractPrincipal}
}

func (h *Handler) SeedSimulation(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	res, err := h.seeder.SeedWorkspaceSimulation(r.Context(), tenantID, userID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "DEMO_SEED_FAILED", "Failed to seed simulation workspace", "Gagal mengisi data simulasi", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, res)
}
