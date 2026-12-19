package preferences

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

type WorkspaceSettings struct {
	DefaultFormsExpanded     bool      `json:"default_forms_expanded"`
	SearchDebounceMS         int       `json:"search_debounce_ms"`
	DefaultPageSize          int       `json:"default_page_size"`
	AuditAutoArchiveEnabled  bool      `json:"audit_auto_archive_enabled"`
	AuditArchiveIntervalDays int       `json:"audit_archive_interval_days"`
	AuditRetentionDays       int       `json:"audit_retention_days"`
	ShowBillingNav           bool      `json:"show_billing_nav"`
	LowStockWarnPct          int       `json:"low_stock_warn_pct"`
	ExpiryWarnDays           int       `json:"expiry_warn_days"`
	ExpiryCriticalDays       int       `json:"expiry_critical_days"`
	UpdatedAt                time.Time `json:"updated_at"`
}

func DefaultWorkspaceSettings() WorkspaceSettings {
	return WorkspaceSettings{
		DefaultFormsExpanded:     false,
		SearchDebounceMS:         350,
		DefaultPageSize:          25,
		AuditAutoArchiveEnabled:  true,
		AuditArchiveIntervalDays: 7,
		AuditRetentionDays:       90,
		ShowBillingNav:           false,
		LowStockWarnPct:          150,
		ExpiryWarnDays:           30,
		ExpiryCriticalDays:       7,
		UpdatedAt:                time.Now().UTC(),
	}
}

func clampInt(v, minV, maxV, fallback int) int {
	if v == 0 {
		return fallback
	}
	if v < minV {
		return minV
	}
	if v > maxV {
		return maxV
	}
	return v
}

func (h *Handler) GetWorkspaceSettings(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Sign in to load settings.", "Masuk terlebih dahulu untuk memuat pengaturan.")
		return
	}

	out := DefaultWorkspaceSettings()
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		qErr := tx.QueryRow(r.Context(), `
			SELECT default_forms_expanded, search_debounce_ms, default_page_size,
			       audit_auto_archive_enabled, audit_archive_interval_days, audit_retention_days,
			       show_billing_nav, low_stock_warn_pct, expiry_warn_days, expiry_critical_days, updated_at
			FROM tenant_settings
			WHERE tenant_id = $1
		`, tenantID).Scan(
			&out.DefaultFormsExpanded, &out.SearchDebounceMS, &out.DefaultPageSize,
			&out.AuditAutoArchiveEnabled, &out.AuditArchiveIntervalDays, &out.AuditRetentionDays,
			&out.ShowBillingNav, &out.LowStockWarnPct, &out.ExpiryWarnDays, &out.ExpiryCriticalDays, &out.UpdatedAt,
		)
		if qErr == pgx.ErrNoRows {
			return nil
		}
		return qErr
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SETTINGS_LOAD_FAILED", "Failed to load workspace settings", "Gagal memuat pengaturan workspace", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) UpdateWorkspaceSettings(w http.ResponseWriter, r *http.Request) {
	_, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Sign in to update settings.", "Masuk terlebih dahulu untuk memperbarui pengaturan.")
		return
	}

	var req WorkspaceSettings
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid request body", "Format JSON tidak valid", err.Error(), err.Error())
		return
	}

	req.SearchDebounceMS = clampInt(req.SearchDebounceMS, 150, 1500, 350)
	req.DefaultPageSize = clampInt(req.DefaultPageSize, 10, 100, 25)
	req.AuditArchiveIntervalDays = clampInt(req.AuditArchiveIntervalDays, 1, 90, 7)
	req.AuditRetentionDays = clampInt(req.AuditRetentionDays, 7, 3650, 90)
	req.LowStockWarnPct = clampInt(req.LowStockWarnPct, 100, 500, 150)
	req.ExpiryWarnDays = clampInt(req.ExpiryWarnDays, 7, 180, 30)
	req.ExpiryCriticalDays = clampInt(req.ExpiryCriticalDays, 1, 30, 7)
	if req.ExpiryCriticalDays >= req.ExpiryWarnDays {
		req.ExpiryCriticalDays = 7
		if req.ExpiryWarnDays <= 7 {
			req.ExpiryCriticalDays = req.ExpiryWarnDays - 1
		}
	}

	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(r.Context(), `
			INSERT INTO tenant_settings (
				tenant_id, default_forms_expanded, search_debounce_ms, default_page_size,
				audit_auto_archive_enabled, audit_archive_interval_days, audit_retention_days,
				show_billing_nav, low_stock_warn_pct, expiry_warn_days, expiry_critical_days, updated_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NOW())
			ON CONFLICT (tenant_id) DO UPDATE SET
				default_forms_expanded = EXCLUDED.default_forms_expanded,
				search_debounce_ms = EXCLUDED.search_debounce_ms,
				default_page_size = EXCLUDED.default_page_size,
				audit_auto_archive_enabled = EXCLUDED.audit_auto_archive_enabled,
				audit_archive_interval_days = EXCLUDED.audit_archive_interval_days,
				audit_retention_days = EXCLUDED.audit_retention_days,
				show_billing_nav = EXCLUDED.show_billing_nav,
				low_stock_warn_pct = EXCLUDED.low_stock_warn_pct,
				expiry_warn_days = EXCLUDED.expiry_warn_days,
				expiry_critical_days = EXCLUDED.expiry_critical_days,
				updated_at = NOW()
			RETURNING updated_at
		`, tenantID, req.DefaultFormsExpanded, req.SearchDebounceMS, req.DefaultPageSize,
			req.AuditAutoArchiveEnabled, req.AuditArchiveIntervalDays, req.AuditRetentionDays,
			req.ShowBillingNav, req.LowStockWarnPct, req.ExpiryWarnDays, req.ExpiryCriticalDays,
		).Scan(&req.UpdatedAt)
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SETTINGS_SAVE_FAILED", "Failed to save workspace settings", "Gagal menyimpan pengaturan workspace", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, req)
}

type UXPreferences struct {
	OnboardingCompleted bool            `json:"onboarding_completed"`
	DashboardConfig     json.RawMessage `json:"dashboard_config"`
	SessionMode         string          `json:"session_mode"`
	SessionMaxMinutes   int             `json:"session_max_minutes"`
	IdleTimeoutMinutes  int             `json:"idle_timeout_minutes"`
}

func NormalizeSessionPolicy(mode string, maxMin, idleMin int) (string, int, int) {
	switch mode {
	case "device_remember", "tab_session", "strict_duration":
	default:
		mode = "device_remember"
	}
	if maxMin < 15 {
		maxMin = 480
	} else if maxMin > 43200 {
		maxMin = 43200
	}
	if idleMin < 0 {
		idleMin = 0
	} else if idleMin > 1440 {
		idleMin = 1440
	}
	return mode, maxMin, idleMin
}

func LoadSessionPolicyForUser(ctx context.Context, tx pgx.Tx, userID uuid.UUID) (mode string, maxMin int, idleMin int) {
	mode, maxMin, idleMin = "device_remember", 480, 0
	err := tx.QueryRow(ctx, `
		SELECT session_mode, session_max_minutes, idle_timeout_minutes
		FROM user_preferences
		WHERE user_id = $1
	`, userID).Scan(&mode, &maxMin, &idleMin)
	if err != nil {
		return "device_remember", 480, 0
	}
	return NormalizeSessionPolicy(mode, maxMin, idleMin)
}

func (h *Handler) GetUXPreferences(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	out := UXPreferences{
		OnboardingCompleted: false,
		DashboardConfig:     json.RawMessage(`{"visible_widgets":["signals","sales_trend","category_valuation","location_valuation","movement_summary"],"chart_days":30,"chart_type":"bar"}`),
		SessionMode:         "device_remember",
		SessionMaxMinutes:   480,
		IdleTimeoutMinutes:  0,
	}
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		var cfg []byte
		qErr := tx.QueryRow(r.Context(), `
			SELECT onboarding_completed, dashboard_config, session_mode, session_max_minutes, idle_timeout_minutes
			FROM user_preferences
			WHERE user_id = $1
		`, userID).Scan(&out.OnboardingCompleted, &cfg, &out.SessionMode, &out.SessionMaxMinutes, &out.IdleTimeoutMinutes)
		if qErr == pgx.ErrNoRows {
			return nil
		}
		if qErr != nil {
			return qErr
		}
		if len(cfg) > 2 && string(cfg) != "{}" {
			out.DashboardConfig = json.RawMessage(cfg)
		}
		out.SessionMode, out.SessionMaxMinutes, out.IdleTimeoutMinutes = NormalizeSessionPolicy(
			out.SessionMode, out.SessionMaxMinutes, out.IdleTimeoutMinutes,
		)
		return nil
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "UX_PREFS_LOAD_FAILED", "Failed to load UX preferences", "Gagal memuat preferensi UX", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, out)
}

func (h *Handler) UpdateUXPreferences(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED", "Authentication required", "Autentikasi diperlukan", "Missing session.", "Sesi tidak ditemukan.")
		return
	}

	var req UXPreferences
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON", "Invalid JSON", "JSON tidak valid", err.Error(), err.Error())
		return
	}
	if len(req.DashboardConfig) == 0 {
		req.DashboardConfig = json.RawMessage(`{}`)
	}
	if !json.Valid(req.DashboardConfig) {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_DASHBOARD_CONFIG", "Invalid dashboard_config JSON", "Konfigurasi dashboard tidak valid", "dashboard_config must be valid JSON.", "dashboard_config harus berupa JSON yang valid.")
		return
	}
	req.SessionMode, req.SessionMaxMinutes, req.IdleTimeoutMinutes = NormalizeSessionPolicy(
		req.SessionMode, req.SessionMaxMinutes, req.IdleTimeoutMinutes,
	)

	def := Default()
	err := db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(r.Context(), `
			INSERT INTO user_preferences (
				user_id, tenant_id, theme_preset, glass_intensity, nav_shell, compact_nav_mode,
				pos_view_mode, font_family, onboarding_completed, dashboard_config,
				session_mode, session_max_minutes, idle_timeout_minutes, updated_at
			) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, NOW())
			ON CONFLICT (user_id) DO UPDATE SET
				onboarding_completed = EXCLUDED.onboarding_completed,
				dashboard_config = CASE
					WHEN EXCLUDED.dashboard_config = '{}'::jsonb THEN user_preferences.dashboard_config
					ELSE EXCLUDED.dashboard_config
				END,
				session_mode = EXCLUDED.session_mode,
				session_max_minutes = EXCLUDED.session_max_minutes,
				idle_timeout_minutes = EXCLUDED.idle_timeout_minutes,
				updated_at = NOW()
		`, userID, tenantID, def.ThemePreset, def.GlassIntensity, def.NavShell, def.CompactNavMode,
			def.PosViewMode, def.FontFamily, req.OnboardingCompleted, string(req.DashboardConfig),
			req.SessionMode, req.SessionMaxMinutes, req.IdleTimeoutMinutes)
		return execErr
	})
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "UX_PREFS_SAVE_FAILED", "Failed to save UX preferences", "Gagal menyimpan preferensi UX", err.Error(), err.Error())
		return
	}
	httpjson.WriteJSON(w, http.StatusOK, req)
}
