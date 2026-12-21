package demo

import (
	"context"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

type Handler struct {
	seeder           *Seeder
	extractPrincipal PrincipalExtractor
	isProd           bool
}

func NewHandler(seeder *Seeder, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{seeder: seeder, extractPrincipal: extractPrincipal}
}

func (h *Handler) SetProductionMode(isProd bool) {
	h.isProd = isProd
}

func (h *Handler) SeedSimulation(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}
	if h.isProd {
		var isDemo bool
		_ = db.WithTenantTx(r.Context(), h.seeder.pool, tenantID, func(tx pgx.Tx) error {
			return tx.QueryRow(r.Context(), `SELECT COALESCE(is_demo, FALSE) FROM tenants WHERE id = $1`, tenantID).Scan(&isDemo)
		})
		if !isDemo {
			httpjson.WriteProblem(w, r, http.StatusForbidden, "DEMO_ONLY_ACTION", "Demo workspace only", "Hanya untuk workspace demo", "Simulation seeding is restricted to demo workspaces in production.", "Pengisian data simulasi hanya diizinkan pada workspace demo.")
			return
		}
	}
	res, err := h.seeder.SeedWorkspaceSimulation(r.Context(), tenantID, userID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "DEMO_SEED_FAILED", "Failed to seed simulation workspace", "Gagal mengisi data simulasi", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, res)
}
