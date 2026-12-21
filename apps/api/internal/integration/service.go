package integration

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

var (
	ErrInvalidAPIKey    = errors.New("invalid or revoked api key")
	ErrPublicAPIDisabled = errors.New("public api module disabled on current plan")
)

var allowedAPIKeyScopes = []string{
	"catalog:read",
	"inventory:read",
	"orders:read",
}

type Service struct {
	pool         *pgxpool.Pool
	allowPrivate bool
	requireHTTPS bool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{
		pool:         pool,
		requireHTTPS: os.Getenv("APP_ENV") == "production",
	}
}

// SetAllowPrivateTargetsForTest toggles SSRF URL checks ONLY for local httptest integration tests.
func (s *Service) SetAllowPrivateTargetsForTest(allow bool) {
	if os.Getenv("APP_ENV") == "production" {
		return
	}
	s.allowPrivate = allow
	if allow {
		s.requireHTTPS = false
	}
}

type APIKeySummary struct {
	ID         uuid.UUID  `json:"id"`
	Name       string     `json:"name"`
	KeyPrefix  string     `json:"key_prefix"`
	Scopes     []string   `json:"scopes"`
	LastUsedAt *time.Time `json:"last_used_at,omitempty"`
	RevokedAt  *time.Time `json:"revoked_at,omitempty"`
	CreatedAt  time.Time  `json:"created_at"`
}

type CreatedAPIKey struct {
	Key          APIKeySummary `json:"key"`
	PlaintextKey string        `json:"plaintext_key"`
}

type WebhookEndpoint struct {
	ID         uuid.UUID `json:"id"`
	URL        string    `json:"url"`
	SecretHint string    `json:"secret_hint"`
	EventTypes []string  `json:"event_types"`
	IsActive   bool      `json:"is_active"`
	CreatedAt  time.Time `json:"created_at"`
}

type CreatedWebhook struct {
	Endpoint WebhookEndpoint `json:"endpoint"`
	Secret   string          `json:"secret"`
}

type WebhookDelivery struct {
	ID           uuid.UUID `json:"id"`
	EndpointID   uuid.UUID `json:"endpoint_id"`
	EndpointURL  string    `json:"endpoint_url"`
	EventType    string    `json:"event_type"`
	StatusCode   *int      `json:"status_code,omitempty"`
	ErrorMessage *string   `json:"error_message,omitempty"`
	DeliveredAt  time.Time `json:"delivered_at"`
}

type PublicProduct struct {
	ID           uuid.UUID `json:"id"`
	SKU          string    `json:"sku"`
	Name         string    `json:"name"`
	CategoryName string    `json:"category_name"`
	BaseUomCode  string    `json:"base_uom_code"`
	UpdatedAt    time.Time `json:"updated_at"`
}

type PublicBalance struct {
	LocationCode string          `json:"location_code"`
	SKU          string          `json:"sku"`
	QtyOnHand    decimal.Decimal `json:"qty_on_hand"`
	QtyInTransit decimal.Decimal `json:"qty_in_transit"`
	UpdatedAt    time.Time       `json:"updated_at"`
}

// SignWebhookPayload signs `<timestamp>.<body>` using HMAC-SHA256 in `t=<ts>,v1=<hex>` format.
func SignWebhookPayload(secret string, ts int64, body []byte) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(strconv.FormatInt(ts, 10)))
	mac.Write([]byte("."))
	mac.Write(body)
	return fmt.Sprintf("t=%d,v1=%s", ts, hex.EncodeToString(mac.Sum(nil)))
}

// VerifyWebhookSignature validates HMAC-SHA256 signature and 5-minute replay tolerance.
func VerifyWebhookSignature(secret, header string, body []byte, now time.Time) bool {
	var tsStr, sigHex string
	for _, part := range strings.Split(header, ",") {
		part = strings.TrimSpace(part)
		if strings.HasPrefix(part, "t=") {
			tsStr = strings.TrimPrefix(part, "t=")
		} else if strings.HasPrefix(part, "v1=") {
			sigHex = strings.TrimPrefix(part, "v1=")
		}
	}
	if tsStr == "" || sigHex == "" {
		return false
	}
	ts, err := strconv.ParseInt(tsStr, 10, 64)
	if err != nil {
		return false
	}
	if math.Abs(float64(now.Unix()-ts)) > 300 {
		return false
	}
	expected := SignWebhookPayload(secret, ts, body)
	var expectedHex string
	for _, part := range strings.Split(expected, ",") {
		if strings.HasPrefix(part, "v1=") {
			expectedHex = strings.TrimPrefix(part, "v1=")
		}
	}
	gotBytes, err1 := hex.DecodeString(sigHex)
	wantBytes, err2 := hex.DecodeString(expectedHex)
	if err1 != nil || err2 != nil {
		return false
	}
	return hmac.Equal(gotBytes, wantBytes)
}

func randomHex(nBytes int) (string, error) {
	buf := make([]byte, nBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func sha256Hex(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func (s *Service) ListAPIKeys(ctx context.Context, tenantID uuid.UUID) ([]APIKeySummary, error) {
	var items []APIKeySummary
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, name, key_prefix, scopes, last_used_at, revoked_at, created_at
			FROM api_keys
			WHERE tenant_id = $1
			ORDER BY created_at DESC
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var k APIKeySummary
			if err := rows.Scan(&k.ID, &k.Name, &k.KeyPrefix, &k.Scopes, &k.LastUsedAt, &k.RevokedAt, &k.CreatedAt); err != nil {
				return err
			}
			items = append(items, k)
		}
		return rows.Err()
	})
	return items, err
}

func (s *Service) CreateAPIKey(ctx context.Context, tenantID uuid.UUID, name string, scopes []string) (CreatedAPIKey, error) {
	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		return CreatedAPIKey{}, errors.New("api key name is required")
	}
	if len(scopes) == 0 {
		scopes = []string{"inventory:read", "catalog:read"}
	} else {
		cleanScopes := make([]string, 0, len(scopes))
		for _, sc := range scopes {
			s := strings.ToLower(strings.TrimSpace(sc))
			if !slices.Contains(allowedAPIKeyScopes, s) {
				return CreatedAPIKey{}, fmt.Errorf("invalid scope %q; allowed: catalog:read, inventory:read, orders:read", sc)
			}
			if !slices.Contains(cleanScopes, s) {
				cleanScopes = append(cleanScopes, s)
			}
		}
		scopes = cleanScopes
	}
	randPart, err := randomHex(18)
	if err != nil {
		return CreatedAPIKey{}, err
	}
	plaintext := "sv_live_" + randPart
	prefix := plaintext[:16]
	hash := sha256Hex(plaintext)
	id := uuid.Must(uuid.NewV7())

	var created APIKeySummary
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO api_keys (id, tenant_id, name, key_prefix, key_hash, scopes)
			VALUES ($1, $2, $3, $4, $5, $6)
			RETURNING id, name, key_prefix, scopes, last_used_at, revoked_at, created_at
		`, id, tenantID, cleanName, prefix, hash, scopes).Scan(
			&created.ID, &created.Name, &created.KeyPrefix, &created.Scopes,
			&created.LastUsedAt, &created.RevokedAt, &created.CreatedAt,
		)
	})
	if err != nil {
		return CreatedAPIKey{}, err
	}
	return CreatedAPIKey{Key: created, PlaintextKey: plaintext}, nil
}

func (s *Service) RevokeAPIKey(ctx context.Context, tenantID, keyID uuid.UUID) error {
	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE api_keys
			SET revoked_at = NOW()
			WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL
		`, tenantID, keyID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errors.New("api key not found or already revoked")
		}
		return nil
	})
}

func (s *Service) AuthenticateAPIKey(ctx context.Context, rawKey string) (uuid.UUID, []string, error) {
	trimmed := strings.TrimSpace(rawKey)
	if trimmed == "" || !strings.HasPrefix(trimmed, "sv_live_") {
		return uuid.Nil, nil, ErrInvalidAPIKey
	}
	hash := sha256Hex(trimmed)

	var keyID, tenantID uuid.UUID
	var scopes []string
	var apiEnabled bool
	err := s.pool.QueryRow(ctx, `
		SELECT api_key_id, tenant_id, scopes, public_api_enabled
		FROM auth_lookup_api_key($1)
	`, hash).Scan(&keyID, &tenantID, &scopes, &apiEnabled)
	if err != nil {
		return uuid.Nil, nil, ErrInvalidAPIKey
	}
	if !apiEnabled {
		return uuid.Nil, nil, ErrPublicAPIDisabled
	}

	periodYM := time.Now().UTC().Format("2006-01")
	_ = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, execErr := tx.Exec(ctx, `
			INSERT INTO tenant_usage_counters (tenant_id, period_ym, api_calls_count)
			VALUES ($1, $2, 1)
			ON CONFLICT (tenant_id, period_ym) DO UPDATE
			SET api_calls_count = tenant_usage_counters.api_calls_count + 1,
			    updated_at = NOW()
		`, tenantID, periodYM)
		return execErr
	})

	return tenantID, scopes, nil
}

func (s *Service) ListWebhooks(ctx context.Context, tenantID uuid.UUID) ([]WebhookEndpoint, error) {
	var items []WebhookEndpoint
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, url, secret, event_types, is_active, created_at
			FROM webhook_endpoints
			WHERE tenant_id = $1
			ORDER BY created_at DESC
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var ep WebhookEndpoint
			var sec string
			if err := rows.Scan(&ep.ID, &ep.URL, &sec, &ep.EventTypes, &ep.IsActive, &ep.CreatedAt); err != nil {
				return err
			}
			if len(sec) >= 8 {
				ep.SecretHint = sec[:8] + "..."
			}
			items = append(items, ep)
		}
		return rows.Err()
	})
	return items, err
}

func (s *Service) CreateWebhook(ctx context.Context, tenantID uuid.UUID, rawURL string, eventTypes []string) (CreatedWebhook, error) {
	u := strings.TrimSpace(rawURL)
	if err := ValidateWebhookURL(u, s.requireHTTPS, s.allowPrivate); err != nil {
		return CreatedWebhook{}, err
	}
	if len(eventTypes) == 0 {
		eventTypes = []string{"inventory.stock_changed", "webhook.test"}
	}
	secRand, err := randomHex(20)
	if err != nil {
		return CreatedWebhook{}, err
	}
	secret := "whsec_" + secRand
	id := uuid.Must(uuid.NewV7())

	var createdAt time.Time
	err = db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			INSERT INTO webhook_endpoints (id, tenant_id, url, secret, event_types, is_active)
			VALUES ($1, $2, $3, $4, $5, TRUE)
			RETURNING created_at
		`, id, tenantID, u, secret, eventTypes).Scan(&createdAt)
	})
	if err != nil {
		return CreatedWebhook{}, err
	}

	return CreatedWebhook{
		Endpoint: WebhookEndpoint{
			ID:         id,
			URL:        u,
			SecretHint: secret[:8] + "...",
			EventTypes: eventTypes,
			IsActive:   true,
			CreatedAt:  createdAt,
		},
		Secret: secret,
	}, nil
}

func (s *Service) DeleteWebhook(ctx context.Context, tenantID, endpointID uuid.UUID) error {
	return db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `DELETE FROM webhook_endpoints WHERE tenant_id = $1 AND id = $2`, tenantID, endpointID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return errors.New("webhook endpoint not found")
		}
		return nil
	})
}

func (s *Service) ListDeliveries(ctx context.Context, tenantID uuid.UUID) ([]WebhookDelivery, error) {
	var items []WebhookDelivery
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT d.id, d.endpoint_id, COALESCE(e.url, ''), d.event_type, d.status_code, d.error_message, d.delivered_at
			FROM webhook_deliveries d
			LEFT JOIN webhook_endpoints e ON e.id = d.endpoint_id
			WHERE d.tenant_id = $1
			ORDER BY d.delivered_at DESC
			LIMIT 50
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var d WebhookDelivery
			if err := rows.Scan(&d.ID, &d.EndpointID, &d.EndpointURL, &d.EventType, &d.StatusCode, &d.ErrorMessage, &d.DeliveredAt); err != nil {
				return err
			}
			items = append(items, d)
		}
		return rows.Err()
	})
	return items, err
}

func (s *Service) EnqueueTestEvent(ctx context.Context, tenantID uuid.UUID, dispatcher *Dispatcher) (uuid.UUID, error) {
	eventID := uuid.Must(uuid.NewV7())
	payload, _ := json.Marshal(map[string]any{
		"event":     "webhook.test",
		"tenant_id": tenantID.String(),
		"sent_at":   time.Now().UTC().Format(time.RFC3339),
	})
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, `
			INSERT INTO outbox_events (id, tenant_id, event_type, payload, status, next_retry_at)
			VALUES ($1, $2, 'webhook.test', $3, 'PENDING', NOW())
		`, eventID, tenantID, payload)
		return err
	})
	if err != nil {
		return uuid.Nil, err
	}
	if dispatcher != nil {
		if err := dispatcher.ProcessTenantEvent(ctx, tenantID, eventID); err != nil {
			return uuid.Nil, err
		}
	}
	return eventID, nil
}

func (s *Service) PublicListProducts(ctx context.Context, tenantID uuid.UUID) ([]PublicProduct, error) {
	var items []PublicProduct
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT id, sku, name, category_name, base_uom_code, updated_at
			FROM products
			WHERE tenant_id = $1 AND deleted_at IS NULL AND is_active = TRUE
			ORDER BY sku ASC
			LIMIT 200
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p PublicProduct
			if err := rows.Scan(&p.ID, &p.SKU, &p.Name, &p.CategoryName, &p.BaseUomCode, &p.UpdatedAt); err != nil {
				return err
			}
			items = append(items, p)
		}
		return rows.Err()
	})
	return items, err
}

func (s *Service) PublicListBalances(ctx context.Context, tenantID uuid.UUID) ([]PublicBalance, error) {
	var items []PublicBalance
	err := db.WithTenantTx(ctx, s.pool, tenantID, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `
			SELECT l.code, p.sku, sb.qty_on_hand, sb.qty_in_transit, sb.updated_at
			FROM stock_balances sb
			JOIN locations l ON l.id = sb.location_id
			JOIN products p ON p.id = sb.product_id
			WHERE sb.tenant_id = $1
			ORDER BY l.code ASC, p.sku ASC
			LIMIT 500
		`, tenantID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var b PublicBalance
			if err := rows.Scan(&b.LocationCode, &b.SKU, &b.QtyOnHand, &b.QtyInTransit, &b.UpdatedAt); err != nil {
				return err
			}
			items = append(items, b)
		}
		return rows.Err()
	})
	return items, err
}
