package preferences

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// PrincipalExtractor allows handler decoupling from auth/middleware packages.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler exposes guardrailed appearance preference endpoints.
type Handler struct {
	pool             *pgxpool.Pool
	extractPrincipal PrincipalExtractor
}

// NewHandler creates a preferences Handler.
func NewHandler(pool *pgxpool.Pool, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{pool: pool, extractPrincipal: extractPrincipal}
}

// LoadForUser fetches a user's appearance preferences inside an RLS-scoped transaction.
func LoadForUser(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (Appearance, error) {
	var a Appearance
	var glassCfg []byte
	err := tx.QueryRow(ctx, `
		SELECT theme_preset, glass_intensity, nav_shell, compact_nav_mode,
		       pos_view_mode, font_family, custom_accent_hex, glass_custom_config
		FROM user_preferences
		WHERE user_id = $1
	`, userID).Scan(
		&a.ThemePreset, &a.GlassIntensity, &a.NavShell, &a.CompactNavMode,
		&a.PosViewMode, &a.FontFamily, &a.CustomAccentHex, &glassCfg,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Default(), nil
	}
	if err != nil {
		return Default(), err
	}
	if len(glassCfg) > 0 && json.Valid(glassCfg) {
		a.GlassCustomConfig = json.RawMessage(glassCfg)
	} else {
		a.GlassCustomConfig = json.RawMessage(`{}`)
	}
	if a.CompactNavMode == "" {
		a.CompactNavMode = "navbar_transform"
	}
	return a, nil
}

// GetAppearance handles GET /v1/preferences/appearance.
func (h *Handler) GetAppearance(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED",
			"Authentication required", "Autentikasi diperlukan",
			"Sign in to load preferences.", "Masuk terlebih dahulu untuk memuat preferensi.")
		return
	}

	var prefs Appearance
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		var loadErr error
		prefs, loadErr = LoadForUser(r.Context(), tx, userID)
		return loadErr
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PREFERENCES_LOAD_FAILED",
			"Failed to load preferences", "Gagal memuat preferensi",
			"Could not query appearance preferences.", "Gagal membaca preferensi tampilan dari database.")
		return
	}

	httpjson.WriteJSON(w, http.StatusOK, prefs)
}

// UpdateAppearance handles PUT /v1/preferences/appearance with WCAG guardrail enforcement.
func (h *Handler) UpdateAppearance(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED",
			"Authentication required", "Autentikasi diperlukan",
			"Sign in to update preferences.", "Masuk terlebih dahulu untuk menyimpan preferensi.")
		return
	}

	var req Appearance
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid request body", "Format JSON tidak valid",
			"Please provide valid appearance JSON fields.", "Pastikan format JSON preferensi tampilan valid.")
		return
	}

	if err := Validate(&req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "APPEARANCE_GUARDRAIL_VIOLATION",
			"Appearance option violates design or WCAG guardrail", "Opsi tampilan melanggar aturan desain atau WCAG",
			err.Error(), err.Error())
		return
	}

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(r.Context(), `
			INSERT INTO user_preferences (
				user_id, tenant_id, theme_preset, glass_intensity, nav_shell, compact_nav_mode,
				pos_view_mode, font_family, custom_accent_hex, glass_custom_config, updated_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW())
			ON CONFLICT (user_id) DO UPDATE SET
				theme_preset = EXCLUDED.theme_preset,
				glass_intensity = EXCLUDED.glass_intensity,
				nav_shell = EXCLUDED.nav_shell,
				compact_nav_mode = EXCLUDED.compact_nav_mode,
				pos_view_mode = EXCLUDED.pos_view_mode,
				font_family = EXCLUDED.font_family,
				custom_accent_hex = EXCLUDED.custom_accent_hex,
				glass_custom_config = EXCLUDED.glass_custom_config,
				updated_at = NOW()
		`, userID, tenantID, req.ThemePreset, req.GlassIntensity, req.NavShell, req.CompactNavMode,
			req.PosViewMode, req.FontFamily, req.CustomAccentHex, string(req.GlassCustomConfig))
		return execErr
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "PREFERENCES_SAVE_FAILED",
			"Failed to save preferences", "Gagal menyimpan preferensi",
			"Could not persist appearance preferences.", "Gagal menyimpan preferensi tampilan ke database.")
		return
	}

	httpjson.WriteJSON(w, http.StatusOK, req)
}
