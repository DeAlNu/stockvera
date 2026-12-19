package middleware_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/DeAlNu/stockvera/apps/api/internal/middleware"
)

func TestRateLimiterIPAndHeaders(t *testing.T) {
	rl := middleware.NewRateLimiter(nil)
	handler := rl.LimitByIP("login", 3, time.Minute)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodPost, "/v1/auth/login", nil)
		req.RemoteAddr = "203.0.113.10:12345"
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("attempt %d expected 200, got %d", i+1, rec.Code)
		}
	}

	req := httptest.NewRequest(http.MethodPost, "/v1/auth/login", nil)
	req.RemoteAddr = "203.0.113.10:12345"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("expected 429 on 4th attempt, got %d", rec.Code)
	}
	if rec.Header().Get("Retry-After") == "" {
		t.Fatalf("expected Retry-After header on 429 response")
	}
}

func TestBruteForceLockoutAndClear(t *testing.T) {
	ctx := context.Background()
	rl := middleware.NewRateLimiter(nil)
	key := "demo-mart:user@test.id"

	for i := 0; i < 4; i++ {
		locked, _ := rl.RecordFailure(ctx, key, 5, 15*time.Minute)
		if locked {
			t.Fatalf("should not lock before 5th failure (got locked at %d)", i+1)
		}
	}
	locked, retrySec := rl.RecordFailure(ctx, key, 5, 15*time.Minute)
	if !locked || retrySec <= 0 {
		t.Fatalf("expected lockout on 5th failure, locked=%v retrySec=%d", locked, retrySec)
	}

	isLocked, _ := rl.CheckLockout(ctx, key)
	if !isLocked {
		t.Fatalf("expected CheckLockout to return true while locked")
	}

	rl.ClearFailures(ctx, key)
	isLocked, _ = rl.CheckLockout(ctx, key)
	if isLocked {
		t.Fatalf("expected CheckLockout to return false after ClearFailures")
	}
}

func TestSecurityHeadersHardening(t *testing.T) {
	h := middleware.SecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	req.Header.Set("X-Forwarded-Proto", "https")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)

	for header, want := range map[string]string{
		"X-Content-Type-Options":            "nosniff",
		"X-Frame-Options":                   "DENY",
		"X-Permitted-Cross-Domain-Policies": "none",
		"Cross-Origin-Opener-Policy":        "same-origin",
		"Cross-Origin-Resource-Policy":      "same-site",
		"Content-Security-Policy":           "default-src 'none'; frame-ancestors 'none'",
		"Strict-Transport-Security":         "max-age=31536000; includeSubDomains",
	} {
		if got := rec.Header().Get(header); got != want {
			t.Fatalf("header %s: got %q, want %q", header, got, want)
		}
	}
}
