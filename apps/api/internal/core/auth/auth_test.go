package auth_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/auth"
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
