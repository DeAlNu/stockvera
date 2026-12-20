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
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
)

func TestDeepAnalyticsRoleScopingAndPulse(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live deep analytics integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
		SELECT auth_bootstrap_tenant($1, $2, 'Analytics Mart', 'id', 'IDR', $3, $4, 'Analytics Owner', 'hash', $5, $6, $7)
	`, tenantID, "an-"+tenantID.String()[24:], userID, "an-"+tenantID.String()[24:]+"@stockvera.test", whID, stID, uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		SELECT $1, $2, 'AN-01', 'Beras Test 5kg', 'Staples', 'BAG', id FROM tax_profiles WHERE tenant_id = $2 AND code = 'EXEMPT' LIMIT 1
	`, prodID, tenantID)
	if err != nil {
		t.Fatalf("insert product: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
		VALUES ($1, $2, $3, 'BAG', 'Bag', 1, TRUE, 70000)
	`, uomID, tenantID, prodID)
	if err != nil {
		t.Fatalf("insert uom: %v", err)
	}

	ledger := inventory.NewLedgerService(appPool)
	if _, err := ledger.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: stID, ProductID: prodID, TxType: "GRN_IN", RefType: "GRN", RefID: uuid.Must(uuid.NewV7()), RefNumber: "GRN-AN-1",
		QtyDelta: decimal.NewFromInt(10), IncomingUnitCost: decimal.NewFromInt(50000), OccurredAt: time.Now().UTC(),
	}}); err != nil {
		t.Fatalf("post grn: %v", err)
	}

	posSvc := pos.NewService(appPool, ledger)
	regs, err := posSvc.ListRegisters(ctx, tenantID)
	if err != nil || len(regs) == 0 {
		t.Fatalf("list registers: %v", err)
	}
	shiftID := uuid.Must(uuid.NewV7())
	if _, err := posSvc.OpenShift(ctx, tenantID, userID, shiftID, stID, regs[0].ID, decimal.NewFromInt(200000)); err != nil {
		t.Fatalf("open shift: %v", err)
	}
	if _, err := posSvc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{{
		ID: uuid.Must(uuid.NewV7()), LocationID: stID, RegisterID: regs[0].ID, ShiftID: shiftID,
		ReceiptNumber: "AN-ORD-01", CustomerGroup: "RETAIL", OccurredAt: time.Now().UTC(),
		Items:    []pos.PushOrderLineInput{{ProductID: prodID, ProductUomID: uomID, QtyUom: decimal.NewFromInt(2), UnitPrice: decimal.NewFromInt(70000)}},
		Payments: []pos.PushPaymentInput{{Method: "QRIS_DYNAMIC", Amount: decimal.NewFromInt(140000), TenderedAmount: decimal.NewFromInt(140000), ExternalRef: "QR-1"}},
	}}); err != nil {
		t.Fatalf("push pos order: %v", err)
	}

	finSvc := finance.NewService(appPool)
	pulse, err := finSvc.GetAnalyticsPulse(ctx, tenantID)
	if err != nil || pulse.OrdersCount != 1 || pulse.LedgerCount < 2 || pulse.SnapshotHash == "" {
		t.Fatalf("unexpected pulse: %+v err=%v", pulse, err)
	}

	now := time.Now().UTC()
	filter := finance.DeepAnalyticsFilter{
		From: now.AddDate(0, 0, -7), To: now.Add(time.Hour), Granularity: "day",
	}

	ownerRep, err := finSvc.GetDeepAnalytics(ctx, tenantID, "OWNER", filter)
	if err != nil {
		t.Fatalf("owner analytics failed: %v", err)
	}
	if !ownerRep.FinancialVisible || !ownerRep.Summary.GrossProfit.GreaterThan(decimal.Zero) {
		t.Fatalf("expected owner financial profit > 0, got %+v", ownerRep.Summary)
	}
	if len(ownerRep.PaymentBreakdown) != 1 || ownerRep.PaymentBreakdown[0].Method != "QRIS_DYNAMIC" {
		t.Fatalf("unexpected payment breakdown: %+v", ownerRep.PaymentBreakdown)
	}

	whRep, err := finSvc.GetDeepAnalytics(ctx, tenantID, "WAREHOUSE", filter)
	if err != nil {
		t.Fatalf("warehouse analytics failed: %v", err)
	}
	if whRep.FinancialVisible || !whRep.Summary.GrossProfit.IsZero() || !whRep.Summary.TotalCOGS.IsZero() {
		t.Fatalf("expected warehouse financial metrics redacted, got %+v", whRep.Summary)
	}
}
