package auth_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestPasswordHashAndVerify(t *testing.T) {
	hash, err := auth.HashPassword("StrongPass123!")
	if err != nil {
		t.Fatalf("hash password: %v", err)
	}

	ok, err := auth.VerifyPassword("StrongPass123!", hash)
	if err != nil || !ok {
		t.Fatalf("expected password verification to succeed, ok=%v err=%v", ok, err)
	}

	wrong, err := auth.VerifyPassword("WrongPass999!", hash)
	if err != nil || wrong {
		t.Fatalf("expected wrong password to fail verification, wrong=%v err=%v", wrong, err)
	}
}

func TestJWTAccessAndRefreshTokens(t *testing.T) {
	svc := auth.NewTokenService("unit-test-secret-key", 15*time.Minute, 24*time.Hour)
	uid := uuid.Must(uuid.NewV7())
	tid := uuid.Must(uuid.NewV7())

	jwtStr, err := svc.IssueAccessToken(uid, tid, "OWNER", "owner@stockvera.test")
	if err != nil {
		t.Fatalf("issue access token: %v", err)
	}

	claims, err := svc.ParseAccessToken(jwtStr)
	if err != nil {
		t.Fatalf("parse access token: %v", err)
	}
	if claims.UserID != uid || claims.TenantID != tid || claims.Role != "OWNER" {
		t.Fatalf("unexpected claims: %+v", claims)
	}

	raw, hash, exp, err := svc.GenerateRefreshToken()
	if err != nil {
		t.Fatalf("generate refresh token: %v", err)
	}
	if raw == "" || len(hash) != 64 || time.Until(exp) <= 0 {
		t.Fatalf("invalid refresh token output")
	}
}

func TestRefreshTokenRotationAndLogoutRevocation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live auth integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
	}

	ctx := context.Background()
	adminPool, err := db.NewPool(ctx, adminURL)
	if err != nil {
		t.Fatalf("connect admin pool: %v", err)
	}
	defer adminPool.Close()

	appPool, err := db.NewPool(ctx, appURL)
	if err != nil {
		t.Fatalf("connect app pool: %v", err)
	}
	defer appPool.Close()

	tokenSvc := auth.NewTokenService("integration-test-secret-minimum-32-chars", 15*time.Minute, 24*time.Hour)
	h := auth.NewHandler(appPool, tokenSvc, func(context.Context) (uuid.UUID, uuid.UUID, bool) {
		return uuid.Nil, uuid.Nil, false
	})

	tenantCode := "auth-" + uuid.Must(uuid.NewV7()).String()[24:]
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE code = $1", tenantCode)
	})

	regBody, _ := json.Marshal(map[string]string{
		"tenant_code": tenantCode,
		"tenant_name": "Auth Hardening Mart",
		"full_name":   "Auth Tester",
		"email":       tenantCode + "@stockvera.test",
		"password":    "StrongPass123!",
		"locale":      "en",
		"currency":    "USD",
	})
	regReq := httptest.NewRequest(http.MethodPost, "/v1/auth/register", bytes.NewReader(regBody))
	regReq.Header.Set("X-Forwarded-Proto", "https")
	regRec := httptest.NewRecorder()
	h.Register(regRec, regReq)
	if regRec.Code != http.StatusCreated {
		t.Fatalf("expected 201 register, got %d (%s)", regRec.Code, regRec.Body.String())
	}

	cookies := regRec.Result().Cookies()
	if len(cookies) == 0 || cookies[0].Name != "sv_refresh" || !cookies[0].Secure || !cookies[0].HttpOnly {
		t.Fatalf("expected Secure+HttpOnly sv_refresh cookie over https proxy, got %+v", cookies)
	}
	firstCookie := cookies[0]

	// 1. Valid refresh rotation returns fresh session + rotated cookie.
	refReq := httptest.NewRequest(http.MethodPost, "/v1/auth/refresh", nil)
	refReq.AddCookie(firstCookie)
	refRec := httptest.NewRecorder()
	h.Refresh(refRec, refReq)
	if refRec.Code != http.StatusOK {
		t.Fatalf("expected 200 refresh, got %d (%s)", refRec.Code, refRec.Body.String())
	}
	rotatedCookies := refRec.Result().Cookies()
	if len(rotatedCookies) == 0 || rotatedCookies[0].Value == "" || rotatedCookies[0].Value == firstCookie.Value {
		t.Fatalf("expected rotated sv_refresh cookie value")
	}

	// 2. Replaying the old already-rotated cookie must be rejected with 401.
	replayReq := httptest.NewRequest(http.MethodPost, "/v1/auth/refresh", nil)
	replayReq.AddCookie(firstCookie)
	replayRec := httptest.NewRecorder()
	h.Refresh(replayRec, replayReq)
	if replayRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 on rotated token replay, got %d", replayRec.Code)
	}

	// 3. Logout revokes the rotated refresh token so subsequent refresh returns 401.
	outReq := httptest.NewRequest(http.MethodPost, "/v1/auth/logout", nil)
	outReq.AddCookie(rotatedCookies[0])
	outRec := httptest.NewRecorder()
	h.Logout(outRec, outReq)
	if outRec.Code != http.StatusOK {
		t.Fatalf("expected 200 logout, got %d", outRec.Code)
	}

	postLogoutReq := httptest.NewRequest(http.MethodPost, "/v1/auth/refresh", nil)
	postLogoutReq.AddCookie(rotatedCookies[0])
	postLogoutRec := httptest.NewRecorder()
	h.Refresh(postLogoutRec, postLogoutReq)
	if postLogoutRec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 refresh after logout revocation, got %d", postLogoutRec.Code)
	}
}
