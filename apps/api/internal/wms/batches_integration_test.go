package wms_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

func TestFEFOExpiryOrderAndDeduction(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live FEFO batch test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	userID := uuid.Must(uuid.NewV7())
	whID := uuid.Must(uuid.NewV7())
	prodID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID)
	})

	if _, err := adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'FEFO Mart', 'en', 'IDR', $3, $4, 'Owner', 'hash', $5, $6, $7)
	`, tenantID, "fb-"+tenantID.String()[24:], userID, "fefo-"+tenantID.String()[24:]+"@stockvera.test", whID, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())); err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}

	var taxID uuid.UUID
	if err := adminPool.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id=$1 AND code='PPN_GENERAL'`, tenantID).Scan(&taxID); err != nil {
		t.Fatalf("fetch tax profile: %v", err)
	}
	if _, err := adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		VALUES ($1, $2, 'UHT-1L', 'UHT Milk 1L', 'Dairy', 'PCS', $3)
	`, prodID, tenantID, taxID); err != nil {
		t.Fatalf("seed product: %v", err)
	}

	svc := wms.NewService(appPool, inventory.NewLedgerService(appPool))
	now := time.Now().UTC()
	expSoon := now.AddDate(0, 0, 5).Format("2006-01-02")
	expLater := now.AddDate(0, 0, 45).Format("2006-01-02")

	// Receive later expiry first, then sooner expiry second.
	if _, err := svc.ReceiveBatch(ctx, tenantID, userID, wms.ReceiveBatchInput{
		LocationID: whID, ProductID: prodID, BatchNumber: "LOT-LATER", ExpiryDate: expLater,
		QtyBase: decimal.NewFromInt(20), UnitCost: decimal.NewFromInt(12000),
	}); err != nil {
		t.Fatalf("receive LOT-LATER: %v", err)
	}
	bSoon, err := svc.ReceiveBatch(ctx, tenantID, userID, wms.ReceiveBatchInput{
		LocationID: whID, ProductID: prodID, BatchNumber: "LOT-SOON", ExpiryDate: expSoon,
		QtyBase: decimal.NewFromInt(10), UnitCost: decimal.NewFromInt(11500),
	})
	if err != nil || bSoon.AlertLevel != "CRITICAL_7D" {
		t.Fatalf("expected CRITICAL_7D alert on LOT-SOON, got %+v err=%v", bSoon, err)
	}

	// Consume 14 PCS -> must drain LOT-SOON (10) completely first, then 4 from LOT-LATER.
	consumed, err := svc.ConsumeBatchFEFO(ctx, tenantID, userID, whID, prodID, decimal.NewFromInt(14), "Store dispatch")
	if err != nil || len(consumed) != 2 || !strings.HasPrefix(consumed[0], "LOT-SOON") {
		t.Fatalf("expected FEFO to consume LOT-SOON first then LOT-LATER, got %v err=%v", consumed, err)
	}

	remaining, err := svc.ListBatches(ctx, tenantID)
	if err != nil || len(remaining) != 1 || remaining[0].BatchNumber != "LOT-LATER" || !remaining[0].QtyRemaining.Equal(decimal.NewFromInt(16)) {
		t.Fatalf("expected 16 remaining in LOT-LATER only, got %+v err=%v", remaining, err)
	}
}
