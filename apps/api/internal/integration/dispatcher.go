package integration

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

type claimedOutboxEvent struct {
	ID         uuid.UUID
	TenantID   uuid.UUID
	EventType  string
	Payload    []byte
	RetryCount int
}

type targetEndpoint struct {
	ID         uuid.UUID
	URL        string
	Secret     string
	EventTypes []string
}

// Dispatcher claims pending outbox_events and signs/delivers outgoing webhooks under tenant RLS.
type Dispatcher struct {
	pool         *pgxpool.Pool
	client       *http.Client
	logger       *slog.Logger
	allowPrivate bool
}

func NewDispatcher(pool *pgxpool.Pool, logger *slog.Logger) *Dispatcher {
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	return &Dispatcher{
		pool:   pool,
		client: NewSafeWebhookHTTPClient(false),
		logger: logger,
	}
}

// SetAllowPrivateTargetsForTest toggles SSRF blocking ONLY for local httptest integration tests.
func (d *Dispatcher) SetAllowPrivateTargetsForTest(allow bool) {
	if os.Getenv("APP_ENV") == "production" {
		return
	}
	d.allowPrivate = allow
	d.client = NewSafeWebhookHTTPClient(allow)
}

// ProcessOnce claims up to 25 ready outbox events, delivers matching HMAC webhooks, and updates outbox status.
func (d *Dispatcher) ProcessOnce(ctx context.Context) (int, error) {
	rows, err := d.pool.Query(ctx, `SELECT id, tenant_id, event_type, payload, retry_count FROM outbox_claim_pending_batch(25)`)
	if err != nil {
		return 0, err
	}
	var batch []claimedOutboxEvent
	for rows.Next() {
		var evt claimedOutboxEvent
		if scanErr := rows.Scan(&evt.ID, &evt.TenantID, &evt.EventType, &evt.Payload, &evt.RetryCount); scanErr != nil {
			rows.Close()
			return 0, scanErr
		}
		batch = append(batch, evt)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}

	processed := 0
	for _, evt := range batch {
		if err := d.deliverEvent(ctx, evt); err != nil {
			d.logger.Error("outbox event processing failed", "event_id", evt.ID, "error", err)
			continue
		}
		processed++
	}
	return processed, nil
}

// ProcessTenantEvent atomically claims and processes a single newly enqueued outbox event for one tenant under RLS.
func (d *Dispatcher) ProcessTenantEvent(ctx context.Context, tenantID, eventID uuid.UUID) error {
	var evt claimedOutboxEvent
	err := db.WithTenantTx(ctx, d.pool, tenantID, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			UPDATE outbox_events
			SET next_retry_at = NOW() + INTERVAL '90 seconds'
			WHERE id = $1 AND tenant_id = $2 AND status = 'PENDING' AND next_retry_at <= NOW()
			RETURNING id, tenant_id, event_type, payload, retry_count
		`, eventID, tenantID).Scan(&evt.ID, &evt.TenantID, &evt.EventType, &evt.Payload, &evt.RetryCount)
	})
	if err != nil {
		return err
	}
	return d.deliverEvent(ctx, evt)
}

func (d *Dispatcher) deliverEvent(ctx context.Context, evt claimedOutboxEvent) error {
	var endpoints []targetEndpoint
	err := db.WithTenantTx(ctx, d.pool, evt.TenantID, func(tx pgx.Tx) error {
		rows, qErr := tx.Query(ctx, `
			SELECT id, url, secret, event_types
			FROM webhook_endpoints
			WHERE tenant_id = $1 AND is_active = TRUE
		`, evt.TenantID)
		if qErr != nil {
			return qErr
		}
		defer rows.Close()
		for rows.Next() {
			var ep targetEndpoint
			if sErr := rows.Scan(&ep.ID, &ep.URL, &ep.Secret, &ep.EventTypes); sErr != nil {
				return sErr
			}
			if slices.Contains(ep.EventTypes, evt.EventType) || slices.Contains(ep.EventTypes, "*") {
				endpoints = append(endpoints, ep)
			}
		}
		return rows.Err()
	})
	if err != nil {
		return err
	}

	if len(endpoints) == 0 {
		return db.WithTenantTx(ctx, d.pool, evt.TenantID, func(tx pgx.Tx) error {
			_, execErr := tx.Exec(ctx, `UPDATE outbox_events SET status = 'PROCESSED' WHERE id = $1`, evt.ID)
			return execErr
		})
	}

	envelope, _ := json.Marshal(map[string]any{
		"id":         evt.ID.String(),
		"event_type": evt.EventType,
		"data":       json.RawMessage(evt.Payload),
		"sent_at":    time.Now().UTC().Format(time.RFC3339),
	})

	anyFailed := false
	for _, ep := range endpoints {
		deliveryID := uuid.Must(uuid.NewV7())
		ts := time.Now().UTC().Unix()
		sig := SignWebhookPayload(ep.Secret, ts, envelope)

		var statusCode *int
		var respBodyStr string
		var errMsg *string

		if valErr := ValidateWebhookURL(ep.URL, false, d.allowPrivate); valErr != nil {
			msg := sanitizeDeliveryError(valErr)
			errMsg = &msg
			anyFailed = true
		} else if req, reqErr := http.NewRequestWithContext(ctx, http.MethodPost, ep.URL, bytes.NewReader(envelope)); reqErr != nil {
			msg := sanitizeDeliveryError(reqErr)
			errMsg = &msg
			anyFailed = true
		} else {
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("X-Stockvera-Event", evt.EventType)
			req.Header.Set("X-Stockvera-Delivery-Id", deliveryID.String())
			req.Header.Set("X-Stockvera-Timestamp", strconvTime(ts))
			req.Header.Set("X-Stockvera-Signature", sig)

			resp, doErr := d.client.Do(req)
			if doErr != nil {
				msg := sanitizeDeliveryError(doErr)
				errMsg = &msg
				anyFailed = true
			} else {
				_, _ = io.ReadAll(io.LimitReader(resp.Body, 4096))
				resp.Body.Close()
				sc := resp.StatusCode
				statusCode = &sc
				if sc < 200 || sc >= 300 {
					msg := "http_status_error"
					errMsg = &msg
					anyFailed = true
				}
			}
		}

		_ = db.WithTenantTx(ctx, d.pool, evt.TenantID, func(tx pgx.Tx) error {
			_, insErr := tx.Exec(ctx, `
				INSERT INTO webhook_deliveries (
					id, tenant_id, endpoint_id, outbox_event_id, event_type, payload, status_code, response_body, error_message
				) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
			`, deliveryID, evt.TenantID, ep.ID, evt.ID, evt.EventType, envelope, statusCode, respBodyStr, errMsg)
			return insErr
		})
	}

	return db.WithTenantTx(ctx, d.pool, evt.TenantID, func(tx pgx.Tx) error {
		if !anyFailed {
			_, execErr := tx.Exec(ctx, `UPDATE outbox_events SET status = 'PROCESSED' WHERE id = $1`, evt.ID)
			return execErr
		}
		nextRetry := evt.RetryCount + 1
		if nextRetry >= 5 {
			_, execErr := tx.Exec(ctx, `
				UPDATE outbox_events SET status = 'FAILED', retry_count = $2 WHERE id = $1
			`, evt.ID, nextRetry)
			return execErr
		}
		backoffSec := (1 << evt.RetryCount) * 15
		_, execErr := tx.Exec(ctx, `
			UPDATE outbox_events
			SET retry_count = $2, next_retry_at = NOW() + ($3 * INTERVAL '1 second')
			WHERE id = $1
		`, evt.ID, nextRetry, backoffSec)
		return execErr
	})
}

func strconvTime(ts int64) string {
	return time.Unix(ts, 0).UTC().Format("20060102150405")[:0] + fmtInt64(ts)
}

func fmtInt64(v int64) string {
	if v == 0 {
		return "0"
	}
	neg := v < 0
	if neg {
		v = -v
	}
	var buf [20]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	if neg {
		i--
		buf[i] = '-'
	}
	return string(buf[i:])
}
