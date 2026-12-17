package wms_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/wms"
)

func TestWMSFullLifecycleAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live WMS integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	prodID := uuid.Must(uuid.NewV7())
	dusUomID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'WMS Lifecycle Mart', 'en', 'IDR', $3, 'wms@stockvera.test', 'WMS Owner', 'hash', $4, $5, $6)
	`, tenantID, "w1-"+tenantID.String()[24:], userID, whID, storeID, uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Tenant', 'en', 'USD', $3, 'other@stockvera.test', 'Other', 'hash', $4, $5, $6)
	`, otherTenantID, "w2-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	var taxID uuid.UUID
	if err := adminPool.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id=$1 AND code='PPN_GENERAL'`, tenantID).Scan(&taxID); err != nil {
		t.Fatalf("fetch tax profile: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		VALUES ($1, $2, 'MNY-1L', 'Cooking Oil 1L', 'Groceries', 'PCS', $3)
	`, prodID, tenantID, taxID)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		INSERT INTO product_uoms (id, tenant_id, product_id, uom_code, uom_name, conversion_to_base, is_base_uom, base_selling_price)
		VALUES
			($1, $2, $3, 'PCS', 'PCS', 1, TRUE, 14000),
			($4, $2, $3, 'DUS', 'DUS', 12, FALSE, 160000)
	`, uuid.Must(uuid.NewV7()), tenantID, prodID, dusUomID)
	if err != nil {
		t.Fatalf("seed product uoms: %v", err)
	}

	ledgerSvc := inventory.NewLedgerService(appPool)
	svc := wms.NewService(appPool, ledgerSvc)

	// 1. Supplier + PO (10 DUS = 120 PCS @ 120,000/DUS)
	sup, err := svc.CreateSupplier(ctx, tenantID, "SUP-01", "PT Sembako Jaya", "081111", 14)
	if err != nil {
		t.Fatalf("create supplier: %v", err)
	}
	po, err := svc.CreatePO(ctx, tenantID, userID, sup.ID, whID, "PO-TEST-001", []wms.POItemInput{{
		ProductID: prodID, ProductUomID: dusUomID, QtyOrdered: decimal.NewFromInt(10), UnitCost: decimal.NewFromInt(120000),
	}})
	if err != nil {
		t.Fatalf("create PO: %v", err)
	}

	// 2. Partial GRN #1: 6 DUS (72 PCS) -> PO becomes PARTIALLY_RECEIVED
	grn1, err := svc.PostGRN(ctx, tenantID, userID, po.ID, "GRN-TEST-01", decimal.Zero, []wms.GRNLineInput{{
		POItemID: po.Items[0].ID, QtyReceivedDoc: decimal.NewFromInt(6),
	}})
	if err != nil {
		t.Fatalf("partial GRN #1 failed: %v", err)
	}
	if grn1.POStatus != "PARTIALLY_RECEIVED" {
		t.Fatalf("expected PARTIALLY_RECEIVED, got %s", grn1.POStatus)
	}

	// 3. Partial GRN #2: 4 DUS (48 PCS) + Rp48,000 landed cost -> PO becomes COMPLETED
	// Base cost on GRN #2 = (4*120,000 + 48,000) / 48 = 528,000 / 48 = 11,000/PCS
	// Combined WAC across 72 @ 10,000 + 48 @ 11,000 = 1,248,000 / 120 = 10,400/PCS
	grn2, err := svc.PostGRN(ctx, tenantID, userID, po.ID, "GRN-TEST-02", decimal.NewFromInt(48000), []wms.GRNLineInput{{
		POItemID: po.Items[0].ID, QtyReceivedDoc: decimal.NewFromInt(4),
	}})
	if err != nil {
		t.Fatalf("partial GRN #2 failed: %v", err)
	}
	if grn2.POStatus != "COMPLETED" {
		t.Fatalf("expected COMPLETED, got %s", grn2.POStatus)
	}

	// 4. Stock Transfer Out 2 DUS (24 PCS) from WH-01 -> ST-01 (IN_TRANSIT)
	tr, err := svc.DispatchTransfer(ctx, tenantID, userID, whID, storeID, "TRF-TEST-01", []wms.TransferLineInput{{
		ProductID: prodID, ProductUomID: dusUomID, QtyDoc: decimal.NewFromInt(2),
	}})
	if err != nil || tr.Status != "IN_TRANSIT" {
		t.Fatalf("dispatch transfer failed: tr=%+v err=%v", tr, err)
	}

	// 5. Receive Transfer 24 PCS at ST-01 -> RECEIVED, transit cleared
	trRecv, err := svc.ReceiveTransfer(ctx, tenantID, userID, tr.ID, []wms.TransferReceiveLine{{
		TransferItemID: tr.Items[0].ID, QtyReceivedBase: decimal.NewFromInt(24),
	}})
	if err != nil || trRecv.Status != "RECEIVED" {
		t.Fatalf("receive transfer failed: tr=%+v err=%v", trRecv, err)
	}

	// 6. Blind Stock Opname at ST-01: system_qty_base MUST be hidden while COUNTING
	op, err := svc.StartOpname(ctx, tenantID, userID, storeID, "OPN-TEST-01", true)
	if err != nil {
		t.Fatalf("start opname failed: %v", err)
	}
	if op.Items[0].SystemQtyBase != nil || op.Items[0].VarianceQtyBase != nil {
		t.Fatalf("blind opname leaked system balance during COUNTING stage!")
	}

	// Submit physical count = 22 PCS (-2 variance) -> REVIEW_VARIANCE -> Approve
	opRev, err := svc.SubmitOpnameCounts(ctx, tenantID, op.ID, []wms.OpnameCountInput{{
		OpnameItemID: op.Items[0].ID, CountedQtyBase: decimal.NewFromInt(22),
	}})
	if err != nil || opRev.Status != "REVIEW_VARIANCE" || opRev.Items[0].VarianceQtyBase == nil {
		t.Fatalf("submit opname counts failed: %+v err=%v", opRev, err)
	}
	if !opRev.Items[0].VarianceQtyBase.Equal(decimal.NewFromInt(-2)) {
		t.Fatalf("expected variance -2, got %s", opRev.Items[0].VarianceQtyBase)
	}

	opDone, err := svc.ApproveOpname(ctx, tenantID, userID, op.ID)
	if err != nil || opDone.Status != "APPROVED" {
		t.Fatalf("approve opname failed: %+v err=%v", opDone, err)
	}

	// Verify WH balance (96 PCS @ 10400) & Store balance (22 PCS @ 10400)
	err = db.WithTenantTx(ctx, appPool, tenantID, func(tx pgx.Tx) error {
		var whQty, whTransit, whWac, stQty decimal.Decimal
		if qErr := tx.QueryRow(ctx, `SELECT qty_on_hand, qty_in_transit, avg_cost FROM stock_balances WHERE location_id=$1 AND product_id=$2`, whID, prodID).
			Scan(&whQty, &whTransit, &whWac); qErr != nil {
			return qErr
		}
		if qErr := tx.QueryRow(ctx, `SELECT qty_on_hand FROM stock_balances WHERE location_id=$1 AND product_id=$2`, storeID, prodID).
			Scan(&stQty); qErr != nil {
			return qErr
		}
		if !whQty.Equal(decimal.NewFromInt(96)) || !whTransit.IsZero() || !whWac.Equal(decimal.NewFromInt(10400)) {
			t.Fatalf("unexpected WH state: qty=%s transit=%s wac=%s", whQty, whTransit, whWac)
		}
		if !stQty.Equal(decimal.NewFromInt(22)) {
			t.Fatalf("unexpected Store qty after opname: got %s want 22", stQty)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("verify final WMS balances: %v", err)
	}

	// 7. Reorder point & alert check
	if err := svc.SetReorderPoint(ctx, tenantID, storeID, prodID, decimal.NewFromInt(25)); err != nil {
		t.Fatalf("set reorder point: %v", err)
	}
	alerts, err := svc.ListReorderAlerts(ctx, tenantID)
	if err != nil || len(alerts) != 1 || alerts[0].SKU != "MNY-1L" {
		t.Fatalf("expected 1 reorder alert for MNY-1L, got %+v err=%v", alerts, err)
	}

	// 8. Cross-tenant RLS isolation: Tenant 2 sees 0 suppliers, POs, transfers, or opnames.
	supOther, _ := svc.ListSuppliers(ctx, otherTenantID)
	poOther, _ := svc.ListPOs(ctx, otherTenantID, nil)
	trOther, _ := svc.ListTransfers(ctx, otherTenantID, nil)
	opOther, _ := svc.ListOpnames(ctx, otherTenantID, nil)
	if len(supOther) != 0 || len(poOther) != 0 || len(trOther) != 0 || len(opOther) != 0 {
		t.Fatalf("RLS leak across tenants! sup=%d po=%d tr=%d op=%d", len(supOther), len(poOther), len(trOther), len(opOther))
	}
}
