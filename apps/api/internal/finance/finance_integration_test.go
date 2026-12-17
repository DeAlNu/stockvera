package finance_test

import (
	"context"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/finance"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
)

func TestFinanceMarginABCAndCoretaxRecap(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live finance integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	storeID := uuid.Must(uuid.NewV7())
	prodA := uuid.Must(uuid.NewV7())
	prodB := uuid.Must(uuid.NewV7())
	uomA := uuid.Must(uuid.NewV7())
	uomB := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Finance Mart', 'en', 'IDR', $3, $4, 'Finance Owner', 'hash', $5, $6, $7)
	`, tenantID, "f4-"+tenantID.String()[24:], userID, "fin-"+tenantID.String()[24:]+"@stockvera.test", whID, storeID, uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Fin Mart', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "f4o-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "other-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	var taxID uuid.UUID
	if err := adminPool.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id=$1 AND code='PPN_GENERAL'`, tenantID).Scan(&taxID); err != nil {
		t.Fatalf("fetch tax profile: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		VALUES
			($1, $2, 'FIN-A', 'Premium Oil 1L', 'Groceries', 'PCS', $4),
			($3, $2, 'FIN-B', 'Mineral Water', 'Beverages', 'PCS', $4)
	`, prodA, tenantID, prodB, taxID)
	if err != nil {
		t.Fatalf("seed products: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
		VALUES
			($1, $2, $3, 'PCS', 'PCS', 1, TRUE, 22200),
			($4, $2, $5, 'PCS', 'PCS', 1, TRUE, 5550)
	`, uomA, tenantID, prodA, uomB, prodB)
	if err != nil {
		t.Fatalf("seed uoms: %v", err)
	}

	ledgerSvc := inventory.NewLedgerService(appPool)
	if _, err := ledgerSvc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{
		{
			LocationID:       storeID,
			ProductID:        prodA,
			TxType:           "MANUAL_ADJ",
			RefType:          "SEED",
			RefID:            uuid.Must(uuid.NewV7()),
			RefNumber:        "SEED-FIN-A",
			QtyDelta:         decimal.NewFromInt(20),
			IncomingUnitCost: decimal.NewFromInt(15000),
		},
		{
			LocationID:       storeID,
			ProductID:        prodB,
			TxType:           "MANUAL_ADJ",
			RefType:          "SEED",
			RefID:            uuid.Must(uuid.NewV7()),
			RefNumber:        "SEED-FIN-B",
			QtyDelta:         decimal.NewFromInt(20),
			IncomingUnitCost: decimal.NewFromInt(3000),
		},
	}); err != nil {
		t.Fatalf("seed opening stock: %v", err)
	}

	posSvc := pos.NewService(appPool, ledgerSvc)
	regs, err := posSvc.ListRegisters(ctx, tenantID)
	if err != nil || len(regs) == 0 {
		t.Fatalf("list registers: %v", err)
	}
	shiftID := uuid.Must(uuid.NewV7())
	if _, err := posSvc.OpenShift(ctx, tenantID, userID, shiftID, storeID, regs[0].ID, decimal.NewFromInt(100000)); err != nil {
		t.Fatalf("open shift: %v", err)
	}

	now := time.Now().UTC()
	if _, err := posSvc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{
		{
			ID:            uuid.Must(uuid.NewV7()),
			LocationID:    storeID,
			RegisterID:    regs[0].ID,
			ShiftID:       shiftID,
			ReceiptNumber: "FIN-REC-001",
			CustomerGroup: "RETAIL",
			OccurredAt:    now,
			Items: []pos.PushOrderLineInput{
				{ProductID: prodA, ProductUomID: uomA, QtyUom: decimal.NewFromInt(10), UnitPrice: decimal.NewFromInt(22200)},
				{ProductID: prodB, ProductUomID: uomB, QtyUom: decimal.NewFromInt(2), UnitPrice: decimal.NewFromInt(5550)},
			},
			Payments: []pos.PushPaymentInput{
				{Method: "CASH", Amount: decimal.NewFromInt(233100), TenderedAmount: decimal.NewFromInt(240000), ChangeAmount: decimal.NewFromInt(6900)},
			},
		},
	}); err != nil {
		t.Fatalf("sync push sale: %v", err)
	}

	finSvc := finance.NewService(appPool)
	from := now.AddDate(0, 0, -1)
	to := now.Add(time.Hour)

	marginRep, err := finSvc.GetMarginAndABCReport(ctx, tenantID, from, to)
	if err != nil {
		t.Fatalf("get margin report: %v", err)
	}
	if marginRep.Summary.OrderCount != 1 || len(marginRep.Items) != 2 {
		t.Fatalf("unexpected report counts: order=%d items=%d", marginRep.Summary.OrderCount, len(marginRep.Items))
	}
	if marginRep.Items[0].SKU != "FIN-A" || marginRep.Items[0].ABCClass != "A" {
		t.Fatalf("expected FIN-A as top Class A SKU, got %+v", marginRep.Items[0])
	}
	if !marginRep.Summary.TotalCOGS.Equal(decimal.NewFromInt(156000)) {
		t.Fatalf("expected COGS 156000 (10*15000 + 2*3000), got %s", marginRep.Summary.TotalCOGS)
	}
	if !marginRep.Summary.GrossProfit.Equal(marginRep.Summary.NetRevenue.Sub(marginRep.Summary.TotalCOGS).Round(2)) {
		t.Fatalf("gross profit mismatch: profit=%s net=%s cogs=%s", marginRep.Summary.GrossProfit, marginRep.Summary.NetRevenue, marginRep.Summary.TotalCOGS)
	}

	coretax, err := finSvc.GetCoretaxPPNRecap(ctx, tenantID, from, to)
	if err != nil {
		t.Fatalf("get coretax recap: %v", err)
	}
	if len(coretax.Profiles) == 0 || !coretax.TotalTax.GreaterThan(decimal.Zero) {
		t.Fatalf("expected non-zero coretax PPN recap, got %+v", coretax)
	}
	csvData, err := finance.RenderCoretaxCSV(coretax)
	if err != nil || !strings.Contains(string(csvData), "PPN_GENERAL") {
		t.Fatalf("expected PPN_GENERAL in CSV output, got err=%v", err)
	}

	// Cross-tenant RLS isolation check
	otherRep, err := finSvc.GetMarginAndABCReport(ctx, otherTenantID, from, to)
	if err != nil {
		t.Fatalf("other tenant report: %v", err)
	}
	if otherRep.Summary.OrderCount != 0 || len(otherRep.Items) != 0 {
		t.Fatalf("RLS leak in finance report: %+v", otherRep)
	}
}
