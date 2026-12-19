package demo_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/billing"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/core/team"
	"github.com/DeAlNu/stockvera/apps/api/internal/demo"
	"github.com/DeAlNu/stockvera/apps/api/internal/integration"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

func TestDemoSeederIdempotencyAndFullLifecycle(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live demo seeder test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	ownerID := uuid.Must(uuid.NewV7())
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID)
	})

	if _, err := adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Demo Mart Sim', 'en', 'IDR', $3, $4, 'Demo Owner', 'hash', $5, $6, $7)
	`, tenantID, "dm-"+tenantID.String()[24:], ownerID, "owner-"+tenantID.String()[24:]+"@demomart.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7())); err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}

	ledger := inventory.NewLedgerService(appPool)
	seeder := demo.NewSeeder(
		appPool,
		ledger,
		team.NewService(appPool),
		wms.NewService(appPool, ledger),
		pos.NewService(appPool, ledger),
		billing.NewService(appPool),
		integration.NewService(appPool),
	)

	res, err := seeder.SeedWorkspaceSimulation(ctx, tenantID, ownerID)
	if err != nil {
		t.Fatalf("seed workspace simulation: %v", err)
	}
	if res.AlreadySeeded || res.LocationsTotal != 7 || res.ProductsCreated != 40 || res.StaffCreated != 6 || res.BatchesCreated != 14 || res.OrdersSeeded != 48 || res.ChannelsSynced != 3 {
		t.Fatalf("unexpected seed result: %+v", res)
	}

	// Second call must be idempotent without creating duplicate records.
	res2, err := seeder.SeedWorkspaceSimulation(ctx, tenantID, ownerID)
	if err != nil || !res2.AlreadySeeded {
		t.Fatalf("expected second seed call to report already_seeded=true, got %+v err=%v", res2, err)
	}
}
