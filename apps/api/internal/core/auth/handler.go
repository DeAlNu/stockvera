package auth

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/preferences"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

// LockoutChecker is implemented by middleware.RateLimiter to avoid import cycles.
type LockoutChecker interface {
	CheckLockout(ctx context.Context, key string) (locked bool, retryAfterSec int)
	RecordFailure(ctx context.Context, key string, maxFailures int, lockDuration time.Duration) (locked bool, retryAfterSec int)
	ClearFailures(ctx context.Context, key string)
}

var (
	tenantCodeRe   = regexp.MustCompile(`^[a-zA-Z0-9-]{3,32}$`)
	dummyArgonHash string
)

func init() {
	if h, err := HashPassword("DummyTimingSafe1!"); err == nil {
		dummyArgonHash = h
	}
}

const (
	loginMaxFailures   = 5
	loginLockDuration  = 15 * time.Minute
	rememberSessionTTL = 30 * 24 * time.Hour
)

// PrincipalExtractor decouples auth handlers from middleware package cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler provides workspace registration, login, logout, and session hydration.
type Handler struct {
	pool             *pgxpool.Pool
	tokens           *TokenService
	extractPrincipal PrincipalExtractor
	limiter          LockoutChecker
}

// NewHandler creates an auth Handler.
func NewHandler(pool *pgxpool.Pool, tokens *TokenService, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{pool: pool, tokens: tokens, extractPrincipal: extractPrincipal}
}

// SetRateLimiter attaches a Redis-backed rate limiter / brute-force lockout tracker.
func (h *Handler) SetRateLimiter(rl LockoutChecker) {
	h.limiter = rl
}

type registerRequest struct {
	TenantCode string `json:"tenant_code"`
	TenantName string `json:"tenant_name"`
	FullName   string `json:"full_name"`
	Email      string `json:"email"`
	Password   string `json:"password"`
	Locale     string `json:"locale"`
	Currency   string `json:"currency"`
}

type loginRequest struct {
	TenantCode string `json:"tenant_code"`
	Email      string `json:"email"`
	Password   string `json:"password"`
}

type userView struct {
	ID              uuid.UUID `json:"id"`
	Email           string    `json:"email"`
	FullName        string    `json:"full_name"`
	RoleCode        string    `json:"role_code"`
	PreferredLocale string    `json:"preferred_locale"`
}

type tenantView struct {
	ID            uuid.UUID `json:"id"`
	Code          string    `json:"code"`
	Name          string    `json:"name"`
	DefaultLocale string    `json:"default_locale"`
	CurrencyCode  string    `json:"currency_code"`
}

type entitlementsView struct {
	PlanCode             string `json:"plan_code"`
	WMSEnabled           bool   `json:"wms_enabled"`
	POSEnabled           bool   `json:"pos_enabled"`
	PublicAPIEnabled     bool   `json:"public_api_enabled"`
	MaxLocations         int32  `json:"max_locations"`
	MaxRegisters         int32  `json:"max_registers"`
	MaxSKUs              int32  `json:"max_skus"`
	MaxMonthlyTx         int32  `json:"max_monthly_tx"`
	HistoryRetentionDays int32  `json:"history_retention_days"`
	AllowNegativeStock   bool   `json:"allow_negative_stock"`
}

type sessionResponse struct {
	AccessToken        string                 `json:"access_token"`
	User               userView               `json:"user"`
	Tenant             tenantView             `json:"tenant"`
	Entitlements       entitlementsView       `json:"entitlements"`
	Preferences        preferences.Appearance `json:"preferences"`
	SessionMode        string                 `json:"session_mode"`
	SessionMaxMinutes  int                    `json:"session_max_minutes"`
	IdleTimeoutMinutes int                    `json:"idle_timeout_minutes"`
}

func isStrongPassword(pw string) bool {
	if len(pw) < 8 {
		return false
	}
	var hasLetter, hasDigit bool
	for _, r := range pw {
		if unicode.IsLetter(r) {
			hasLetter = true
		} else if unicode.IsDigit(r) {
			hasDigit = true
		}
	}
	return hasLetter && hasDigit
}

// Register creates a new tenant workspace with a 14-day Unified Business trial.
func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON payload", "Payload JSON tidak valid",
			"Check registration fields and try again.", "Periksa field pendaftaran dan coba lagi.")
		return
	}

	req.TenantCode = strings.ToLower(strings.TrimSpace(req.TenantCode))
	req.TenantName = strings.TrimSpace(req.TenantName)
	req.FullName = strings.TrimSpace(req.FullName)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))

	if !tenantCodeRe.MatchString(req.TenantCode) || req.TenantName == "" || req.FullName == "" || !strings.Contains(req.Email, "@") {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR",
			"Invalid workspace registration input", "Data pendaftaran tidak valid",
			"Provide workspace code (3-32 alphanumeric/hyphen), name, full name, valid email, and password (>= 8 chars).",
			"Isi kode workspace (3-32 alfanumerik/strip), nama, nama lengkap, email valid, dan kata sandi (>= 8 karakter).")
		return
	}

	if !isStrongPassword(req.Password) {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "WEAK_PASSWORD",
			"Password too weak", "Kata sandi terlalu lemah",
			"Password must be at least 8 characters and include both letters and numbers.",
			"Kata sandi minimal 8 karakter dan wajib mengandung huruf serta angka.")
		return
	}

	pwHash, err := HashPassword(req.Password)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "WEAK_PASSWORD",
			"Password too short", "Kata sandi terlalu pendek",
			"Password must be at least 8 characters.", "Kata sandi minimal 8 karakter.")
		return
	}

	locale := "en"
	if req.Locale == "id" {
		locale = "id"
	}
	currency := "USD"
	if strings.EqualFold(req.Currency, "IDR") {
		currency = "IDR"
	}

	tenantID := uuid.Must(uuid.NewV7())
	userID := uuid.Must(uuid.NewV7())
	whID := uuid.Must(uuid.NewV7())
	storeID := uuid.Must(uuid.NewV7())
	subID := uuid.Must(uuid.NewV7())

	_, err = h.pool.Exec(r.Context(), `
		SELECT auth_bootstrap_tenant($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
	`, tenantID, req.TenantCode, req.TenantName, locale, currency, userID, req.Email, req.FullName, pwHash, whID, storeID, subID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			httpjson.WriteProblem(w, r, http.StatusConflict, "WORKSPACE_EXISTS",
				"Workspace code already exists", "Kode workspace sudah terdaftar",
				"Choose a different workspace code.", "Silakan pilih kode workspace lain.")
			return
		}
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "REGISTER_FAILED",
			"Registration failed", "Pendaftaran gagal",
			"Could not create workspace.", "Gagal membuat workspace baru.")
		return
	}

	resp, rawRefresh, expiresAt, err := h.buildAndPersistSession(r.Context(), tenantID, userID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SESSION_CREATE_FAILED",
			"Failed to initialize session", "Gagal membuat sesi",
			"Workspace created, please sign in.", "Workspace berhasil dibuat, silakan masuk.")
		return
	}

	setRefreshCookie(w, r, rawRefresh, expiresAt, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusCreated, resp)
}

// Login authenticates a tenant user and issues a Bearer JWT + HttpOnly refresh cookie.
func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := httpjson.DecodeJSON(w, r, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON payload", "Payload JSON tidak valid",
			"Provide tenant_code, email, and password.", "Masukkan tenant_code, email, dan kata sandi.")
		return
	}

	normTenant := strings.ToLower(strings.TrimSpace(req.TenantCode))
	normEmail := strings.ToLower(strings.TrimSpace(req.Email))
	lockKey := "login:" + normTenant + ":" + normEmail

	if h.limiter != nil {
		if locked, retrySec := h.limiter.CheckLockout(r.Context(), lockKey); locked {
			w.Header().Set("Retry-After", strconv.Itoa(retrySec))
			httpjson.WriteProblem(w, r, http.StatusTooManyRequests, "ACCOUNT_LOCKED",
				"Account temporarily locked",
				"Akun dikunci sementara",
				"Too many failed login attempts. Please wait 15 minutes before retrying.",
				"Terlalu banyak percobaan login gagal. Silakan tunggu 15 menit sebelum mencoba lagi.")
			return
		}
	}

	var (
		userID, tenantID                        uuid.UUID
		tenantCode, tenantName, email, fullName string
		roleCode, prefLocale, pwHash            string
		isActive                                bool
	)
	err := h.pool.QueryRow(r.Context(), `
		SELECT user_id, tenant_id, tenant_code, tenant_name, email, full_name, role_code, preferred_locale, password_hash, is_active
		FROM auth_lookup_user($1, $2)
	`, normTenant, normEmail).Scan(
		&userID, &tenantID, &tenantCode, &tenantName, &email, &fullName, &roleCode, &prefLocale, &pwHash, &isActive,
	)
	if err != nil {
		// Constant-time dummy check to prevent user enumeration timing leaks.
		if dummyArgonHash != "" {
			_, _ = VerifyPassword(req.Password, dummyArgonHash)
		}
		if h.limiter != nil {
			if locked, retrySec := h.limiter.RecordFailure(r.Context(), lockKey, loginMaxFailures, loginLockDuration); locked {
				w.Header().Set("Retry-After", strconv.Itoa(retrySec))
				httpjson.WriteProblem(w, r, http.StatusTooManyRequests, "ACCOUNT_LOCKED",
					"Account temporarily locked", "Akun dikunci sementara",
					"Too many failed login attempts. Please wait 15 minutes before retrying.",
					"Terlalu banyak percobaan login gagal. Silakan tunggu 15 menit sebelum mencoba lagi.")
				return
			}
		}
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Invalid workspace, email, or password", "Workspace, email, atau kata sandi salah",
			"Verify your workspace code and credentials.", "Periksa kembali kode workspace dan kredensial Anda.")
		return
	}
	if !isActive {
		httpjson.WriteProblem(w, r, http.StatusForbidden, "ACCOUNT_DISABLED",
			"Account disabled", "Akun dinonaktifkan",
			"Contact your workspace owner.", "Hubungi pemilik workspace Anda.")
		return
	}

	matched, verifyErr := VerifyPassword(req.Password, pwHash)
	if verifyErr != nil || !matched {
		if h.limiter != nil {
			if locked, retrySec := h.limiter.RecordFailure(r.Context(), lockKey, loginMaxFailures, loginLockDuration); locked {
				w.Header().Set("Retry-After", strconv.Itoa(retrySec))
				httpjson.WriteProblem(w, r, http.StatusTooManyRequests, "ACCOUNT_LOCKED",
					"Account temporarily locked", "Akun dikunci sementara",
					"Too many failed login attempts. Please wait 15 minutes before retrying.",
					"Terlalu banyak percobaan login gagal. Silakan tunggu 15 menit sebelum mencoba lagi.")
				return
			}
		}
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_CREDENTIALS",
			"Invalid workspace, email, or password", "Workspace, email, atau kata sandi salah",
			"Verify your workspace code and credentials.", "Periksa kembali kode workspace dan kredensial Anda.")
		return
	}

	if h.limiter != nil {
		h.limiter.ClearFailures(r.Context(), lockKey)
	}

	resp, rawRefresh, expiresAt, err := h.buildAndPersistSession(r.Context(), tenantID, userID)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "LOGIN_FAILED",
			"Login failed", "Gagal masuk",
			"Could not start session.", "Gagal memulai sesi pengguna.")
		return
	}

	setRefreshCookie(w, r, rawRefresh, expiresAt, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusOK, resp)
}

// Refresh rotates the HttpOnly sv_refresh cookie and issues a fresh short-lived Bearer JWT.
func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	cookie, err := r.Cookie("sv_refresh")
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "REFRESH_MISSING",
			"Refresh token missing", "Token refresh tidak ditemukan",
			"Sign in again to continue.", "Silakan masuk kembali untuk melanjutkan.")
		return
	}

	oldHash := HashToken(cookie.Value)
	newRaw, newHash, newExp, err := h.tokens.GenerateRefreshToken()
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "REFRESH_FAILED",
			"Refresh failed", "Gagal memperbarui sesi",
			"Could not rotate refresh token.", "Gagal memutar token refresh.")
		return
	}

	var tenantID, userID uuid.UUID
	err = h.pool.QueryRow(r.Context(), `
		SELECT tenant_id, user_id
		FROM auth_rotate_refresh_token($1, $2, $3, $4)
	`, oldHash, uuid.Must(uuid.NewV7()), newHash, newExp).Scan(&tenantID, &userID)
	if err != nil {
		clearRefreshCookie(w, r)
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_REFRESH",
			"Session expired or revoked", "Sesi kedaluwarsa atau telah dicabut",
			"Sign in again to start a new session.", "Silakan masuk kembali untuk memulai sesi baru.")
		return
	}

	var resp sessionResponse
	if err := h.loadTenantContext(r.Context(), tenantID, userID, &resp); err != nil {
		clearRefreshCookie(w, r)
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "SESSION_UNAVAILABLE",
			"Session unavailable", "Sesi tidak tersedia",
			"Account or tenant is unavailable.", "Akun atau tenant tidak ditemukan.")
		return
	}

	accessToken, err := h.tokens.IssueAccessToken(userID, tenantID, resp.User.RoleCode, resp.User.Email)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "TOKEN_ISSUE_FAILED",
			"Token issuance failed", "Gagal menerbitkan token",
			"Retry authentication.", "Coba autentikasi ulang.")
		return
	}
	resp.AccessToken = accessToken

	cookieExp := newExp
	if resp.SessionMode == "device_remember" {
		cookieExp = time.Now().UTC().Add(rememberSessionTTL)
		_ = db.WithTenantTx(r.Context(), h.pool, tenantID, func(tx pgx.Tx) error {
			_, updErr := tx.Exec(r.Context(), `UPDATE refresh_tokens SET expires_at = $1 WHERE token_hash = $2`, cookieExp, newHash)
			return updErr
		})
	} else if resp.SessionMode == "strict_duration" {
		strictExp := time.Now().UTC().Add(time.Duration(resp.SessionMaxMinutes) * time.Minute)
		if strictExp.Before(cookieExp) {
			cookieExp = strictExp
		}
	}

	setRefreshCookie(w, r, newRaw, cookieExp, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusOK, resp)
}

// Logout clears the refresh cookie and revokes the token hash in PostgreSQL.
func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie("sv_refresh"); err == nil && cookie.Value != "" {
		hash := HashToken(cookie.Value)
		_, _ = h.pool.Exec(r.Context(), `SELECT auth_revoke_refresh_token($1)`, hash)
	}
	clearRefreshCookie(w, r)
	httpjson.WriteJSON(w, http.StatusOK, map[string]bool{"logged_out": true})
}

// Me returns the current authenticated user, tenant, entitlements, and appearance preferences.
func (h *Handler) Me(w http.ResponseWriter, r *http.Request) {
	userID, tenantID, ok := h.extractPrincipal(r.Context())
	if !ok {
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED",
			"Authentication required", "Autentikasi diperlukan",
			"Sign in to access your workspace.", "Masuk untuk mengakses workspace Anda.")
		return
	}

	var resp sessionResponse
	err := h.loadTenantContext(r.Context(), tenantID, userID, &resp)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "SESSION_NOT_FOUND",
			"Session context not found", "Sesi tidak ditemukan",
			"Account or tenant is unavailable.", "Akun atau tenant tidak ditemukan.")
		return
	}

	httpjson.WriteJSON(w, http.StatusOK, resp)
}

func (h *Handler) buildAndPersistSession(ctx context.Context, tenantID, userID uuid.UUID) (sessionResponse, string, time.Time, error) {
	var resp sessionResponse
	rawRefresh, tokenHash, expiresAt, err := h.tokens.GenerateRefreshToken()
	if err != nil {
		return resp, "", time.Time{}, err
	}

	err = db.WithTenantTx(ctx, h.pool, tenantID, func(tx pgx.Tx) error {
		if err := querySessionTx(ctx, tx, tenantID, userID, &resp); err != nil {
			return err
		}
		switch resp.SessionMode {
		case "device_remember":
			expiresAt = time.Now().UTC().Add(rememberSessionTTL)
		case "strict_duration":
			expiresAt = time.Now().UTC().Add(time.Duration(resp.SessionMaxMinutes) * time.Minute)
		default:
			expiresAt = time.Now().UTC().Add(24 * time.Hour)
		}
		tokID := uuid.Must(uuid.NewV7())
		_, execErr := tx.Exec(ctx, `
			INSERT INTO refresh_tokens (id, tenant_id, user_id, token_hash, expires_at)
			VALUES ($1, $2, $3, $4, $5)
		`, tokID, tenantID, userID, tokenHash, expiresAt)
		return execErr
	})
	if err != nil {
		return resp, "", time.Time{}, err
	}

	accessToken, err := h.tokens.IssueAccessToken(userID, tenantID, resp.User.RoleCode, resp.User.Email)
	if err != nil {
		return resp, "", time.Time{}, err
	}
	resp.AccessToken = accessToken
	return resp, rawRefresh, expiresAt, nil
}

func (h *Handler) loadTenantContext(ctx context.Context, tenantID, userID uuid.UUID, out *sessionResponse) error {
	return db.WithTenantTx(ctx, h.pool, tenantID, func(tx pgx.Tx) error {
		return querySessionTx(ctx, tx, tenantID, userID, out)
	})
}

func querySessionTx(ctx context.Context, tx pgx.Tx, tenantID, userID uuid.UUID, out *sessionResponse) error {
	var prefLocale *string
	err := tx.QueryRow(ctx, `
		SELECT u.id, u.email, u.full_name, u.role_code, u.preferred_locale,
		       t.id, t.code, t.name, t.default_locale, t.currency_code
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		WHERE u.id = $1 AND t.id = $2
	`, userID, tenantID).Scan(
		&out.User.ID, &out.User.Email, &out.User.FullName, &out.User.RoleCode, &prefLocale,
		&out.Tenant.ID, &out.Tenant.Code, &out.Tenant.Name, &out.Tenant.DefaultLocale, &out.Tenant.CurrencyCode,
	)
	if err != nil {
		return err
	}
	if prefLocale != nil && *prefLocale != "" {
		out.User.PreferredLocale = *prefLocale
	} else {
		out.User.PreferredLocale = out.Tenant.DefaultLocale
	}

	err = tx.QueryRow(ctx, `
		SELECT plan_code, wms_enabled, pos_enabled, public_api_enabled,
		       max_locations, max_registers, max_skus, max_monthly_tx, history_retention_days, allow_negative_stock
		FROM tenant_entitlements
		WHERE tenant_id = $1
	`, tenantID).Scan(
		&out.Entitlements.PlanCode,
		&out.Entitlements.WMSEnabled,
		&out.Entitlements.POSEnabled,
		&out.Entitlements.PublicAPIEnabled,
		&out.Entitlements.MaxLocations,
		&out.Entitlements.MaxRegisters,
		&out.Entitlements.MaxSKUs,
		&out.Entitlements.MaxMonthlyTx,
		&out.Entitlements.HistoryRetentionDays,
		&out.Entitlements.AllowNegativeStock,
	)
	if err != nil {
		return err
	}

	prefs, err := preferences.LoadForUser(ctx, tx, userID)
	if err != nil {
		return err
	}
	out.Preferences = prefs
	out.SessionMode, out.SessionMaxMinutes, out.IdleTimeoutMinutes = preferences.LoadSessionPolicyForUser(ctx, tx, userID)
	return nil
}

func isSecureRequest(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https")
}

func setRefreshCookie(w http.ResponseWriter, r *http.Request, raw string, expires time.Time, sessionMode string) {
	c := &http.Cookie{
		Name:     "sv_refresh",
		Value:    raw,
		Path:     "/",
		HttpOnly: true,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	}
	// Browser-tab session mode omits Expires so cookie clears when browser closes.
	if sessionMode != "tab_session" {
		c.Expires = expires
	}
	http.SetCookie(w, c)
}

func clearRefreshCookie(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     "sv_refresh",
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}
