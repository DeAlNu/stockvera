package finance_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/finance"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

func TestDashboardSummaryMetricsAndSignals(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live dashboard integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	stID := uuid.Must(uuid.NewV7())
	prodID := uuid.Must(uuid.NewV7())
	uomID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Dash Mart', 'id', 'IDR', $3, $4, 'Dash Owner', 'hash', $5, $6, $7)
	`, tenantID, "dm-"+tenantID.String()[24:], userID, "dash-"+tenantID.String()[24:]+"@stockvera.test", whID, stID, uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		SELECT $1, $2, 'DASH-01', 'Demo Milk', 'Dairy', 'PCS', id FROM tax_profiles WHERE tenant_id = $2 AND code = 'PPN_GENERAL' LIMIT 1
	`, prodID, tenantID)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
		VALUES ($1, $2, $3, 'PCS', 'Piece', 1, TRUE, 15000)
	`, uomID, tenantID, prodID)
	if err != nil {
		t.Fatalf("insert uom: %v", err)
	}

	ledger := inventory.NewLedgerService(appPool)
	wmsSvc := wms.NewService(appPool, ledger)
	_, err = wmsSvc.ReceiveBatch(ctx, tenantID, userID, wms.ReceiveBatchInput{
		LocationID:  whID,
		ProductID:   prodID,
		BatchNumber: "LOT-DASH-CRITICAL",
		ExpiryDate:  time.Now().UTC().AddDate(0, 0, 3).Format("2006-01-02"),
		QtyBase:     decimal.NewFromInt(10),
		UnitCost:    decimal.NewFromInt(10000),
	})
	if err != nil {
		t.Fatalf("receive batch: %v", err)
	}

	finSvc := finance.NewService(appPool)
	sum, err := finSvc.GetDashboardSummary(ctx, tenantID, 30)
	if err != nil {
		t.Fatalf("get dashboard summary: %v", err)
	}
	if sum.KPIs.TotalSKUs != 1 || sum.KPIs.CriticalExpiryCount != 1 {
		t.Fatalf("unexpected KPIs: %+v", sum.KPIs)
	}
	if !sum.KPIs.TotalValuation.Equal(decimal.RequireFromString("100000.00")) {
		t.Fatalf("expected valuation 100000.00, got %s", sum.KPIs.TotalValuation.String())
	}
	if len(sum.ValuationByCategory) == 0 || len(sum.ValuationByLocation) == 0 || len(sum.MovementsByType) == 0 || len(sum.Alerts) == 0 {
		t.Fatalf("expected non-empty summary slices: %+v", sum)
	}
}
