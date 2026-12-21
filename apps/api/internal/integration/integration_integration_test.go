package integration_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestAPIKeyAuthHMACWebhookDispatchAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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

	tenantID := uuid.Must(uuid.NewV7())
	otherTenantID := uuid.Must(uuid.NewV7())
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Integration Mart', 'en', 'IDR', $3, $4, 'Owner', 'hash', $5, $6, $7)
	`, tenantID, "i4-"+tenantID.String()[24:], uuid.Must(uuid.NewV7()), "int-"+tenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Integration', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "i4o-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "other-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	svc := integration.NewService(appPool)
	svc.SetAllowPrivateTargetsForTest(true)
	if _, err := svc.CreateAPIKey(ctx, tenantID, "Bad Scope Key", []string{"admin:*"}); err == nil {
		t.Fatalf("expected arbitrary scope admin:* to be rejected")
	}
	createdKey, err := svc.CreateAPIKey(ctx, tenantID, "ERP Sync Key", []string{"inventory:read"})
	if err != nil {
		t.Fatalf("create api key: %v", err)
	}

	authTenant, _, err := svc.AuthenticateAPIKey(ctx, createdKey.PlaintextKey)
	if err != nil || authTenant != tenantID {
		t.Fatalf("expected valid API key auth for %s, got tenant=%s err=%v", tenantID, authTenant, err)
	}

	// Setup local test webhook receiver and verify HMAC-SHA256 signature.
	receivedSig := make(chan bool, 1)
	var whSecret string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		sig := r.Header.Get("X-Stockvera-Signature")
		valid := integration.VerifyWebhookSignature(whSecret, sig, body, time.Now().UTC())
		receivedSig <- valid
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"ok":true}`))
	}))
	defer srv.Close()

	ep, err := svc.CreateWebhook(ctx, tenantID, srv.URL, []string{"webhook.test"})
	if err != nil {
		t.Fatalf("create webhook: %v", err)
	}
	whSecret = ep.Secret

	dispatcher := integration.NewDispatcher(appPool, nil)
	dispatcher.SetAllowPrivateTargetsForTest(true)
	if _, err := svc.EnqueueTestEvent(ctx, tenantID, dispatcher); err != nil {
		t.Fatalf("enqueue test event: %v", err)
	}

	select {
	case ok := <-receivedSig:
		if !ok {
			t.Fatalf("webhook receiver failed HMAC-SHA256 verification")
		}
	case <-time.After(5 * time.Second):
		t.Fatalf("timed out waiting for webhook delivery")
	}

	deliveries, err := svc.ListDeliveries(ctx, tenantID)
	if err != nil || len(deliveries) == 0 || deliveries[0].StatusCode == nil || *deliveries[0].StatusCode != 200 {
		t.Fatalf("expected recorded 200 delivery log, got %+v err=%v", deliveries, err)
	}

	// Revoke key and verify immediate rejection.
	if err := svc.RevokeAPIKey(ctx, tenantID, createdKey.Key.ID); err != nil {
		t.Fatalf("revoke api key: %v", err)
	}
	if _, _, err := svc.AuthenticateAPIKey(ctx, createdKey.PlaintextKey); err == nil {
		t.Fatalf("expected revoked API key to fail auth")
	}

	// Cross-tenant RLS isolation check.
	otherKeys, err := svc.ListAPIKeys(ctx, otherTenantID)
	if err != nil || len(otherKeys) != 0 {
		t.Fatalf("RLS leak: other tenant saw %d keys (err=%v)", len(otherKeys), err)
	}
	otherDeliveries, err := svc.ListDeliveries(ctx, otherTenantID)
	if err != nil || len(otherDeliveries) != 0 {
		t.Fatalf("RLS leak: other tenant saw %d deliveries (err=%v)", len(otherDeliveries), err)
	}
}
