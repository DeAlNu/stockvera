package middleware

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/httpjson"
)

const principalContextKey contextKey = "stockvera_principal"

// JTIDenylistChecker checks whether a logged-out JWT ID has been revoked.
type JTIDenylistChecker interface {
	IsJTIDenied(ctx context.Context, jti string) bool
}

// Principal identifies the authenticated tenant user on a request.
type Principal struct {
	UserID   uuid.UUID
	TenantID uuid.UUID
	Role     string
	Email    string
	App      string
	JTI      string
}

// PrincipalFromContext retrieves the authenticated Principal from context.
func PrincipalFromContext(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(principalContextKey).(Principal)
	return p, ok
}

// Authenticate validates Bearer JWT tokens and populates Principal in context.
func Authenticate(tokens *auth.TokenService) func(http.Handler) http.Handler {
	return AuthenticateWithDenylist(tokens, nil)
}

// AuthenticateWithDenylist validates Bearer JWT tokens and rejects explicitly logged-out JTIs.
func AuthenticateWithDenylist(tokens *auth.TokenService, denylist JTIDenylistChecker) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			rawAuth := r.Header.Get("Authorization")
			if !strings.HasPrefix(rawAuth, "Bearer ") {
				httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED",
					"Authentication required", "Autentikasi diperlukan",
					"Missing or invalid Bearer access token.", "Token akses Bearer tidak ditemukan atau tidak valid.")
				return
			}

			tokenStr := strings.TrimSpace(strings.TrimPrefix(rawAuth, "Bearer "))
			claims, err := tokens.ParseAccessToken(tokenStr)
			if err != nil {
				httpjson.WriteProblem(w, r, http.StatusUnauthorized, "INVALID_TOKEN",
					"Invalid or expired token", "Token tidak valid atau kedaluwarsa",
					"Please sign in again to obtain a fresh session.", "Silakan masuk kembali untuk memperbarui sesi Anda.")
				return
			}

			if denylist != nil && claims.ID != "" && denylist.IsJTIDenied(r.Context(), claims.ID) {
				httpjson.WriteProblem(w, r, http.StatusUnauthorized, "TOKEN_REVOKED",
					"Session ended", "Sesi telah berakhir",
					"This session has been signed out. Please sign in again.", "Sesi ini sudah keluar. Silakan masuk kembali.")
				return
			}

			app := claims.App
			if app == "" {
				app = "backoffice"
			}
			ctx := context.WithValue(r.Context(), principalContextKey, Principal{
				UserID:   claims.UserID,
				TenantID: claims.TenantID,
				Role:     claims.Role,
				Email:    claims.Email,
				App:      app,
				JTI:      claims.ID,
			})
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

// RequireRoles restricts endpoint access to specific RBAC role codes.
func RequireRoles(roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFromContext(r.Context())
			if !ok || !slices.Contains(roles, p.Role) {
				httpjson.WriteProblem(w, r, http.StatusForbidden, "FORBIDDEN_ROLE",
					"Insufficient permissions", "Izin tidak mencukupi",
					"Your role does not permit this operation.", "Peran akun Anda tidak mengizinkan tindakan ini.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// RequireModule enforces tenant_entitlements inside WithTenantTx for modular WMS/POS/API access.
func RequireModule(pool *pgxpool.Pool, module string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p, ok := PrincipalFromContext(r.Context())
			if !ok {
				httpjson.WriteProblem(w, r, http.StatusUnauthorized, "UNAUTHORIZED",
					"Authentication required", "Autentikasi diperlukan",
					"Missing authenticated principal.", "Identitas pengguna terautentikasi tidak ditemukan.")
				return
			}

			var wmsEnabled, posEnabled, apiEnabled bool
			err := db.WithTenantTx(r.Context(), pool, p.TenantID, func(tx pgx.Tx) error {
				return tx.QueryRow(r.Context(), `
					SELECT wms_enabled, pos_enabled, public_api_enabled
					FROM tenant_entitlements
					WHERE tenant_id = $1
				`, p.TenantID).Scan(&wmsEnabled, &posEnabled, &apiEnabled)
			})
			if err != nil {
				httpjson.WriteProblem(w, r, http.StatusInternalServerError, "ENTITLEMENT_CHECK_FAILED",
					"Unable to verify workspace plan", "Gagal memeriksa paket workspace",
					"Could not load tenant entitlements.", "Gagal memuat hak akses modul tenant.")
				return
			}

			allowed := (module == "wms" && wmsEnabled) ||
				(module == "pos" && posEnabled) ||
				(module == "public_api" && apiEnabled)

			if !allowed {
				httpjson.WriteProblem(w, r, http.StatusForbidden, "MODULE_NOT_ENTITLED",
					"Module upgrade required", "Perlu upgrade modul",
					"This module is not enabled in your active subscription plan.",
					"Modul ini belum aktif pada paket langganan workspace Anda.")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
