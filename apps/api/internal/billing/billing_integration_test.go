package billing_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/billing"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestBillingPlanChangeAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live billing integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	userID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Billing Mart', 'en', 'IDR', $3, $4, 'Owner', 'hash', $5, $6, $7)
	`, tenantID, "b4-"+tenantID.String()[24:], userID, "bill-"+tenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Billing', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "b4o-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "other-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	svc := billing.NewService(appPool)
	ov, err := svc.ChangePlan(ctx, tenantID, userID, "UNIFIED_BUSINESS", "ANNUAL", "IDR", "XENDIT")
	if err != nil {
		t.Fatalf("change plan to UNIFIED_BUSINESS: %v", err)
	}
	if ov.Subscription.PlanCode != "UNIFIED_BUSINESS" || ov.Subscription.BillingCycle != "ANNUAL" || !ov.Entitlements.PublicAPIEnabled {
		t.Fatalf("unexpected subscription state after upgrade: %+v %+v", ov.Subscription, ov.Entitlements)
	}
	if len(ov.Invoices) != 1 || !ov.Invoices[0].Amount.Equal(decimal.NewFromInt(2868000)) {
		t.Fatalf("expected 1 PAID invoice of 2868000 IDR, got %+v", ov.Invoices)
	}

	// Verify downgrade to STARTER_FREE adjusts quota caps gracefully.
	ov2, err := svc.ChangePlan(ctx, tenantID, userID, "STARTER_FREE", "MONTHLY", "IDR", "XENDIT")
	if err != nil {
		t.Fatalf("downgrade to STARTER_FREE: %v", err)
	}
	if ov2.Subscription.Status != "FREE_TIER" || ov2.Entitlements.WMSEnabled || ov2.Entitlements.MaxSKUs != 250 {
		t.Fatalf("unexpected entitlements after downgrade: %+v %+v", ov2.Subscription, ov2.Entitlements)
	}
	if len(ov2.Invoices) != 2 {
		t.Fatalf("expected 2 invoices recorded, got %d", len(ov2.Invoices))
	}

	// Cross-tenant RLS isolation check.
	otherOv, err := svc.GetOverview(ctx, otherTenantID)
	if err != nil {
		t.Fatalf("other tenant overview: %v", err)
	}
	if len(otherOv.Invoices) != 0 {
		t.Fatalf("RLS leak: other tenant saw %d invoices", len(otherOv.Invoices))
	}
}
