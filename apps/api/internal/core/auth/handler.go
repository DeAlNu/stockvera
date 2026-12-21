package auth

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/netip"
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

// JTIDenylister is implemented by middleware.RateLimiter to revoke access tokens on logout.
type JTIDenylister interface {
	DenyJTI(ctx context.Context, jti string, ttl time.Duration)
}

// ClientIPFunc extracts the real client IP using trusted proxy rules.
type ClientIPFunc func(r *http.Request) string

var (
	tenantCodeRe   = regexp.MustCompile(`^[a-zA-Z0-9-]{3,32}$`)
	dummyArgonHash string
	allowedDemoRoles = map[string]bool{
		"OWNER":      true,
		"MANAGER":    true,
		"WAREHOUSE":  true,
		"CASHIER":    true,
		"ACCOUNTANT": true,
	}
)

func init() {
	if h, err := HashPassword("DummyTimingSafe1!"); err == nil {
		dummyArgonHash = h
	}
}

const (
	authMaxBodyBytes   int64 = 64 << 10 // 64 KB
	loginMaxFailures         = 5
	loginLockDuration        = 15 * time.Minute
	rememberSessionTTL       = 30 * 24 * time.Hour
	defaultSessionTTL        = 7 * 24 * time.Hour
)

// PrincipalExtractor decouples auth handlers from middleware package cycles.
type PrincipalExtractor func(ctx context.Context) (userID uuid.UUID, tenantID uuid.UUID, ok bool)

// Handler provides workspace registration, login, demo session, logout, and session hydration.
type Handler struct {
	pool             *pgxpool.Pool
	tokens           *TokenService
	extractPrincipal PrincipalExtractor
	limiter          LockoutChecker
	denylist         JTIDenylister
	clientIP         ClientIPFunc
}

// NewHandler creates an auth Handler.
func NewHandler(pool *pgxpool.Pool, tokens *TokenService, extractPrincipal PrincipalExtractor) *Handler {
	return &Handler{
		pool:             pool,
		tokens:           tokens,
		extractPrincipal: extractPrincipal,
		clientIP:         fallbackClientIP,
	}
}

// SetRateLimiter attaches a Redis-backed rate limiter / brute-force lockout tracker.
func (h *Handler) SetRateLimiter(rl LockoutChecker) {
	h.limiter = rl
}

// SetJTIDenylister attaches a Redis-backed denylist for immediate access token revocation on logout.
func (h *Handler) SetJTIDenylister(d JTIDenylister) {
	h.denylist = d
}

// SetClientIPFunc attaches the trusted-proxy-aware client IP extractor.
func (h *Handler) SetClientIPFunc(fn ClientIPFunc) {
	if fn != nil {
		h.clientIP = fn
	}
}

func fallbackClientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(strings.TrimSpace(r.RemoteAddr))
	if err == nil && host != "" {
		if addr, pErr := netip.ParseAddr(host); pErr == nil {
			return addr.Unmap().String()
		}
		return host
	}
	return r.RemoteAddr
}

func requestAppName(r *http.Request) string {
	if strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Stockvera-App")), "pos") {
		return "pos"
	}
	return "backoffice"
}

func cookieNamesForApp(app string) (refreshName, hintName string) {
	if app == "pos" {
		return "sv_pos_refresh", "sv_pos_has_session"
	}
	return "sv_refresh", "sv_has_session"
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
	ID                  uuid.UUID   `json:"id"`
	Email               string      `json:"email"`
	FullName            string      `json:"full_name"`
	RoleCode            string      `json:"role_code"`
	PreferredLocale     string      `json:"preferred_locale"`
	AssignedLocationIDs []uuid.UUID `json:"assigned_location_ids"`
}

type tenantView struct {
	ID            uuid.UUID `json:"id"`
	Code          string    `json:"code"`
	Name          string    `json:"name"`
	DefaultLocale string    `json:"default_locale"`
	CurrencyCode  string    `json:"currency_code"`
	IsDemo        bool      `json:"is_demo"`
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

func isStrongPassword(pw, tenantCode, email string) (bool, string, string) {
	if len(pw) < 8 || len(pw) > 128 {
		return false,
			"Password must be between 8 and 128 characters.",
			"Kata sandi harus antara 8 hingga 128 karakter."
	}
	var hasLetter, hasDigit bool
	for _, r := range pw {
		if unicode.IsLetter(r) {
			hasLetter = true
		} else if unicode.IsDigit(r) {
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return false,
			"Password must include both letters and numbers.",
			"Kata sandi wajib mengandung huruf serta angka."
	}
	lowPW := strings.ToLower(pw)
	if tc := strings.ToLower(strings.TrimSpace(tenantCode)); len(tc) >= 3 && strings.Contains(lowPW, tc) {
		return false,
			"Password cannot contain the workspace code.",
			"Kata sandi tidak boleh mengandung kode workspace."
	}
	if atIdx := strings.Index(email, "@"); atIdx >= 3 {
		local := strings.ToLower(strings.TrimSpace(email[:atIdx]))
		if len(local) >= 3 && strings.Contains(lowPW, local) {
			return false,
				"Password cannot contain your email username.",
				"Kata sandi tidak boleh mengandung nama pengguna email Anda."
		}
	}
	return true, "", ""
}

// Register creates a new tenant workspace.
func (h *Handler) Register(w http.ResponseWriter, r *http.Request) {
	var req registerRequest
	if err := httpjson.DecodeJSONLimited(w, r, authMaxBodyBytes, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON payload", "Payload JSON tidak valid",
			"Check registration fields and try again.", "Periksa field pendaftaran dan coba lagi.")
		return
	}

	req.TenantCode = strings.ToLower(strings.TrimSpace(req.TenantCode))
	req.TenantName = strings.TrimSpace(req.TenantName)
	req.FullName = strings.TrimSpace(req.FullName)
	req.Email = strings.ToLower(strings.TrimSpace(req.Email))

	if !tenantCodeRe.MatchString(req.TenantCode) ||
		req.TenantName == "" || len(req.TenantName) > 120 ||
		req.FullName == "" || len(req.FullName) > 120 ||
		!strings.Contains(req.Email, "@") || len(req.Email) > 160 {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "VALIDATION_ERROR",
			"Invalid workspace registration input", "Data pendaftaran tidak valid",
			"Provide workspace code (3-32 alphanumeric/hyphen), name (<=120), full name (<=120), and valid email (<=160).",
			"Isi kode workspace (3-32 alfanumerik/strip), nama (<=120), nama lengkap (<=120), dan email valid (<=160).")
		return
	}

	if okPW, enMsg, idMsg := isStrongPassword(req.Password, req.TenantCode, req.Email); !okPW {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "WEAK_PASSWORD",
			"Password too weak", "Kata sandi terlalu lemah", enMsg, idMsg)
		return
	}

	pwHash, err := HashPassword(req.Password)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "WEAK_PASSWORD",
			"Password rejected", "Kata sandi ditolak",
			"Password must be between 8 and 128 characters.", "Kata sandi harus antara 8 hingga 128 karakter.")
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

	app := requestAppName(r)
	resp, rawRefresh, expiresAt, err := h.buildAndPersistSession(r.Context(), tenantID, userID, app)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "SESSION_CREATE_FAILED",
			"Failed to initialize session", "Gagal membuat sesi",
			"Workspace created, please sign in.", "Workspace berhasil dibuat, silakan masuk.")
		return
	}

	setRefreshCookie(w, r, app, rawRefresh, expiresAt, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusCreated, resp)
}

// Login authenticates a tenant user and issues a Bearer JWT + app-scoped HttpOnly refresh cookie.
func (h *Handler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := httpjson.DecodeJSONLimited(w, r, authMaxBodyBytes, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON payload", "Payload JSON tidak valid",
			"Provide tenant_code, email, and password.", "Masukkan tenant_code, email, dan kata sandi.")
		return
	}

	normTenant := strings.ToLower(strings.TrimSpace(req.TenantCode))
	normEmail := strings.ToLower(strings.TrimSpace(req.Email))
	if len(normTenant) == 0 || len(normTenant) > 64 || len(normEmail) == 0 || len(normEmail) > 254 || len(req.Password) > 128 {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_INPUT_LENGTH",
			"Invalid credential format", "Format kredensial tidak valid",
			"Check field lengths for workspace code, email, and password.",
			"Periksa panjang karakter kode workspace, email, dan kata sandi.")
		return
	}

	// SEC-01: For the public demo workspace, key lockouts per (IP, email) so one visitor cannot lock out recruiters.
	callerIP := h.clientIP(r)
	lockKey := "login:" + normTenant + ":" + normEmail
	if normTenant == "demo-mart" {
		lockKey = "login:demo:" + callerIP + ":" + normEmail
	}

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

	app := requestAppName(r)
	resp, rawRefresh, expiresAt, err := h.buildAndPersistSession(r.Context(), tenantID, userID, app)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "LOGIN_FAILED",
			"Login failed", "Gagal masuk",
			"Could not start session.", "Gagal memulai sesi pengguna.")
		return
	}

	setRefreshCookie(w, r, app, rawRefresh, expiresAt, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusOK, resp)
}

// DemoSession issues a passwordless session strictly for the public is_demo=TRUE workspace (SEC-01).
func (h *Handler) DemoSession(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Role string `json:"role"`
	}
	if err := httpjson.DecodeJSONLimited(w, r, authMaxBodyBytes, &req); err != nil {
		httpjson.WriteProblem(w, r, http.StatusBadRequest, "INVALID_JSON",
			"Invalid JSON payload", "Payload JSON tidak valid",
			"Provide role.", "Masukkan peran demo.")
		return
	}
	role := strings.ToUpper(strings.TrimSpace(req.Role))
	if role == "" {
		role = "OWNER"
	}
	if !allowedDemoRoles[role] {
		httpjson.WriteProblem(w, r, http.StatusUnprocessableEntity, "INVALID_DEMO_ROLE",
			"Invalid demo role", "Peran demo tidak valid",
			"Supported demo roles: OWNER, MANAGER, WAREHOUSE, CASHIER, ACCOUNTANT.",
			"Peran demo yang didukung: OWNER, MANAGER, WAREHOUSE, CASHIER, ACCOUNTANT.")
		return
	}

	var userID, tenantID uuid.UUID
	var matchedRole string
	err := h.pool.QueryRow(r.Context(), `
		SELECT user_id, tenant_id, role_code
		FROM auth_lookup_demo_user($1)
	`, role).Scan(&userID, &tenantID, &matchedRole)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusNotFound, "DEMO_UNAVAILABLE",
			"Demo workspace unavailable", "Workspace demo belum tersedia",
			"The demo sandbox is not initialized.", "Sandbox demo belum diinisialisasi.")
		return
	}

	app := requestAppName(r)
	resp, rawRefresh, expiresAt, err := h.buildAndPersistSession(r.Context(), tenantID, userID, app)
	if err != nil {
		httpjson.WriteProblem(w, r, http.StatusInternalServerError, "DEMO_SESSION_FAILED",
			"Failed to start demo session", "Gagal memulai sesi demo",
			"Could not create demo session.", "Tidak dapat membuat sesi demo saat ini.")
		return
	}

	setRefreshCookie(w, r, app, rawRefresh, expiresAt, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusOK, resp)
}

// Refresh rotates the app-scoped HttpOnly refresh cookie and issues a fresh short-lived Bearer JWT.
func (h *Handler) Refresh(w http.ResponseWriter, r *http.Request) {
	app := requestAppName(r)
	refreshName, _ := cookieNamesForApp(app)

	cookie, err := r.Cookie(refreshName)
	if err != nil || strings.TrimSpace(cookie.Value) == "" {
		clearRefreshCookie(w, r, app)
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
		clearRefreshCookie(w, r, app)
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_REFRESH",
			"Session expired or revoked", "Sesi kedaluwarsa atau telah dicabut",
			"Sign in again to start a new session.", "Silakan masuk kembali untuk memulai sesi baru.")
		return
	}

	var resp sessionResponse
	if err := h.loadTenantContext(r.Context(), tenantID, userID, &resp); err != nil {
		clearRefreshCookie(w, r, app)
		httpjson.WriteProblem(w, r, http.StatusUnauthorized, "SESSION_UNAVAILABLE",
			"Session unavailable", "Sesi tidak tersedia",
			"Account or tenant is unavailable.", "Akun atau tenant tidak ditemukan.")
		return
	}

	accessToken, err := h.tokens.IssueAccessTokenWithAudience(userID, tenantID, resp.User.RoleCode, resp.User.Email, app)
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

	setRefreshCookie(w, r, app, newRaw, cookieExp, resp.SessionMode)
	httpjson.WriteJSON(w, http.StatusOK, resp)
}

// Logout clears the app-scoped refresh cookie, revokes the token hash in PostgreSQL, and denylists the access token JTI.
func (h *Handler) Logout(w http.ResponseWriter, r *http.Request) {
	app := requestAppName(r)
	refreshName, _ := cookieNamesForApp(app)

	if cookie, err := r.Cookie(refreshName); err == nil && cookie.Value != "" {
		hash := HashToken(cookie.Value)
		_, _ = h.pool.Exec(r.Context(), `SELECT auth_revoke_refresh_token($1)`, hash)
	}

	if h.denylist != nil {
		if rawAuth := r.Header.Get("Authorization"); strings.HasPrefix(rawAuth, "Bearer ") {
			tokenStr := strings.TrimSpace(strings.TrimPrefix(rawAuth, "Bearer "))
			if claims, err := h.tokens.ParseAccessToken(tokenStr); err == nil && claims.ID != "" && claims.ExpiresAt != nil {
				if ttl := time.Until(claims.ExpiresAt.Time); ttl > 0 {
					h.denylist.DenyJTI(r.Context(), claims.ID, ttl)
				}
			}
		}
	}

	clearRefreshCookie(w, r, app)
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

func (h *Handler) buildAndPersistSession(ctx context.Context, tenantID, userID uuid.UUID, app string) (sessionResponse, string, time.Time, error) {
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
			expiresAt = time.Now().UTC().Add(defaultSessionTTL)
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

	accessToken, err := h.tokens.IssueAccessTokenWithAudience(userID, tenantID, resp.User.RoleCode, resp.User.Email, app)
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
		       t.id, t.code, t.name, t.default_locale, t.currency_code, COALESCE(t.is_demo, FALSE)
		FROM users u
		JOIN tenants t ON t.id = u.tenant_id
		WHERE u.id = $1 AND t.id = $2
	`, userID, tenantID).Scan(
		&out.User.ID, &out.User.Email, &out.User.FullName, &out.User.RoleCode, &prefLocale,
		&out.Tenant.ID, &out.Tenant.Code, &out.Tenant.Name, &out.Tenant.DefaultLocale, &out.Tenant.CurrencyCode, &out.Tenant.IsDemo,
	)
	if err != nil {
		return err
	}
	if prefLocale != nil && *prefLocale != "" {
		out.User.PreferredLocale = *prefLocale
	} else {
		out.User.PreferredLocale = out.Tenant.DefaultLocale
	}

	out.User.AssignedLocationIDs = []uuid.UUID{}
	if locRows, lErr := tx.Query(ctx, `
		SELECT location_id FROM user_location_assignments WHERE tenant_id = $1 AND user_id = $2 ORDER BY location_id ASC
	`, tenantID, userID); lErr == nil {
		for locRows.Next() {
			var lid uuid.UUID
			if locRows.Scan(&lid) == nil {
				out.User.AssignedLocationIDs = append(out.User.AssignedLocationIDs, lid)
			}
		}
		locRows.Close()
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

func setRefreshCookie(w http.ResponseWriter, r *http.Request, app, raw string, expires time.Time, sessionMode string) {
	refreshName, hintName := cookieNamesForApp(app)
	c := &http.Cookie{
		Name:     refreshName,
		Value:    raw,
		Path:     "/",
		HttpOnly: true,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	}
	hint := &http.Cookie{
		Name:     hintName,
		Value:    "1",
		Path:     "/",
		HttpOnly: false,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	}
	if sessionMode != "tab_session" {
		c.Expires = expires
		hint.Expires = expires
	}
	http.SetCookie(w, c)
	http.SetCookie(w, hint)
}

func clearRefreshCookie(w http.ResponseWriter, r *http.Request, app string) {
	refreshName, hintName := cookieNamesForApp(app)
	http.SetCookie(w, &http.Cookie{
		Name:     refreshName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
	http.SetCookie(w, &http.Cookie{
		Name:     hintName,
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: false,
		Secure:   isSecureRequest(r),
		SameSite: http.SameSiteLaxMode,
	})
}
