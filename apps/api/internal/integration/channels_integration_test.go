package integration_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestOmnichannelStockPushWithBufferAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live omnichannel test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	whID := uuid.Must(uuid.NewV7())
	prodID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	if _, err := adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Omni Mart', 'en', 'IDR', $3, $4, 'Owner', 'hash', $5, $6, $7)
	`, tenantID, "om-"+tenantID.String()[24:], userID, "omni-"+tenantID.String()[24:]+"@stockvera.test", whID, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())); err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}
	if _, err := adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Omni', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "omo-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "omo-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())); err != nil {
		t.Fatalf("bootstrap other tenant: %v", err)
	}

	var taxID uuid.UUID
	_ = adminPool.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id=$1 AND code='PPN_GENERAL'`, tenantID).Scan(&taxID)
	_, _ = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		VALUES ($1, $2, 'OMN-01', 'Organic Coffee 250g', 'Beverages', 'PCS', $3)
	`, prodID, tenantID, taxID)

	ledger := inventory.NewLedgerService(appPool)
	if _, err := ledger.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{
		{LocationID: whID, ProductID: prodID, TxType: "MANUAL_ADJ", RefType: "SEED", RefID: uuid.Must(uuid.NewV7()), RefNumber: "SEED-OMNI", QtyDelta: decimal.NewFromInt(35), IncomingUnitCost: decimal.NewFromInt(45000)},
	}); err != nil {
		t.Fatalf("seed stock: %v", err)
	}

	svc := integration.NewService(appPool)
	connID, err := svc.ConnectChannel(ctx, tenantID, whID, "SHOPEE", "Omni Coffee Official", "shp-9981", decimal.NewFromInt(5))
	if err != nil {
		t.Fatalf("connect shopee: %v", err)
	}
	if _, err := svc.AddChannelMapping(ctx, tenantID, connID, prodID, "item-1001", "SHP-COF-250"); err != nil {
		t.Fatalf("add mapping: %v", err)
	}

	syncLog, err := svc.SyncChannelStock(ctx, tenantID, connID)
	if err != nil || syncLog.ItemsSynced != 1 || syncLog.Status != "SUCCESS" {
		t.Fatalf("sync stock failed: %+v err=%v", syncLog, err)
	}

	conns, logs, err := svc.ListChannels(ctx, tenantID)
	if err != nil || len(conns) != 1 || len(logs) != 1 {
		t.Fatalf("expected 1 conn + 1 log, got conns=%d logs=%d err=%v", len(conns), len(logs), err)
	}
	if !conns[0].Mappings[0].LastPushedQty.Equal(decimal.NewFromInt(30)) {
		t.Fatalf("expected buffer-adjusted pushed qty 30 (35 - 5), got %s", conns[0].Mappings[0].LastPushedQty)
	}

	otherConns, _, err := svc.ListChannels(ctx, otherTenantID)
	if err != nil || len(otherConns) != 0 {
		t.Fatalf("RLS leak on channels: got %d err=%v", len(otherConns), err)
	}
}
