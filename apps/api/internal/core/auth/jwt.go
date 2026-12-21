package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
)

// Claims defines the signed JWT payload for authenticated tenant requests.
type Claims struct {
	UserID   uuid.UUID `json:"uid"`
	TenantID uuid.UUID `json:"tid"`
	Role     string    `json:"role"`
	Email    string    `json:"email"`
	App      string    `json:"app,omitempty"`
	jwt.RegisteredClaims
}

// TokenService issues and verifies HS256 access JWTs and opaque refresh tokens.
type TokenService struct {
	secret     []byte
	accessTTL  time.Duration
	refreshTTL time.Duration
}

// NewTokenService initializes a TokenService.
func NewTokenService(secret string, accessTTL, refreshTTL time.Duration) *TokenService {
	return &TokenService{
		secret:     []byte(secret),
		accessTTL:  accessTTL,
		refreshTTL: refreshTTL,
	}
}

// IssueAccessToken signs an HS256 JWT for the default backoffice audience.
func (s *TokenService) IssueAccessToken(userID, tenantID uuid.UUID, role, email string) (string, error) {
	return s.IssueAccessTokenWithAudience(userID, tenantID, role, email, "backoffice")
}

// IssueAccessTokenWithAudience signs an HS256 JWT scoped to a specific client app audience with a unique JTI.
func (s *TokenService) IssueAccessTokenWithAudience(userID, tenantID uuid.UUID, role, email, aud string) (string, error) {
	if aud != "pos" {
		aud = "backoffice"
	}
	now := time.Now().UTC()
	jti := uuid.Must(uuid.NewV7()).String()
	claims := Claims{
		UserID:   userID,
		TenantID: tenantID,
		Role:     role,
		Email:    email,
		App:      aud,
		RegisteredClaims: jwt.RegisteredClaims{
			ID:        jti,
			Subject:   userID.String(),
			Audience:  jwt.ClaimStrings{aud},
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.accessTTL)),
			Issuer:    "stockvera-api",
		},
	}

	tok := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	signed, err := tok.SignedString(s.secret)
	if err != nil {
		return "", fmt.Errorf("sign access token: %w", err)
	}
	return signed, nil
}

// ParseAccessToken validates a bearer JWT and extracts Claims.
func (s *TokenService) ParseAccessToken(tokenStr string) (*Claims, error) {
	tok, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, fmt.Errorf("unexpected signing method: %v", t.Header["alg"])
		}
		return s.secret, nil
	}, jwt.WithIssuer("stockvera-api"))
	if err != nil {
		return nil, err
	}
	claims, ok := tok.Claims.(*Claims)
	if !ok || !tok.Valid || claims.UserID == uuid.Nil || claims.TenantID == uuid.Nil {
		return nil, errors.New("invalid token claims")
	}
	return claims, nil
}

// GenerateRefreshToken creates a random opaque refresh token and its SHA-256 hex digest.
func (s *TokenService) GenerateRefreshToken() (rawToken string, tokenHash string, expiresAt time.Time, err error) {
	buf := make([]byte, 32)
	if _, err = rand.Read(buf); err != nil {
		return "", "", time.Time{}, fmt.Errorf("generate refresh token: %w", err)
	}
	rawToken = base64.RawURLEncoding.EncodeToString(buf)
	tokenHash = HashToken(rawToken)
	expiresAt = time.Now().UTC().Add(s.refreshTTL)
	return rawToken, tokenHash, expiresAt, nil
}

// HashToken hashes an opaque token using SHA-256.
func HashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}
