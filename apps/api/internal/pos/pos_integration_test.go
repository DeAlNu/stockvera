package pos_test

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
	"github.com/DeAlNu/stockvera/apps/api/internal/pos"
)

func TestPOSLifecycleIdempotencyReturnAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live POS integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	pcsUomID := uuid.Must(uuid.NewV7())
	dusUomID := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	email := "pos-" + tenantID.String()[24:] + "@stockvera.test"
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'POS Lifecycle Mart', 'en', 'IDR', $3, $4, 'POS Cashier', 'hash', $5, $6, $7)
	`, tenantID, "p3-"+tenantID.String()[24:], userID, email, whID, storeID, uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other POS Tenant', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "p3o-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "other-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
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
	`, pcsUomID, tenantID, prodID, dusUomID)
	if err != nil {
		t.Fatalf("seed product uoms: %v", err)
	}

	ledgerSvc := inventory.NewLedgerService(appPool)
	_, err = ledgerSvc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{
		{
			LocationID:       storeID,
			ProductID:        prodID,
			TxType:           "MANUAL_ADJ",
			RefType:          "SEED",
			RefID:            uuid.Must(uuid.NewV7()),
			RefNumber:        "SEED-POS-001",
			QtyDelta:         decimal.NewFromInt(24),
			IncomingUnitCost: decimal.NewFromInt(11500),
			Notes:            "Opening store stock for POS test",
		},
	})
	if err != nil {
		t.Fatalf("seed opening stock: %v", err)
	}

	svc := pos.NewService(appPool, ledgerSvc)

	regs, err := svc.ListRegisters(ctx, tenantID)
	if err != nil || len(regs) == 0 {
		t.Fatalf("expected seeded register REG-01, got len=%d err=%v", len(regs), err)
	}
	regID := regs[0].ID

	shiftID := uuid.Must(uuid.NewV7())
	shift, err := svc.OpenShift(ctx, tenantID, userID, shiftID, storeID, regID, decimal.NewFromInt(500000))
	if err != nil {
		t.Fatalf("open shift: %v", err)
	}
	if !shift.OpeningCash.Equal(decimal.NewFromInt(500000)) {
		t.Fatalf("expected opening cash 500000, got %s", shift.OpeningCash)
	}

	pull, err := svc.SyncPull(ctx, tenantID, storeID, 0)
	if err != nil {
		t.Fatalf("sync pull: %v", err)
	}
	if len(pull.Products) == 0 || len(pull.Uoms) < 2 || len(pull.Balances) == 0 {
		t.Fatalf("incomplete sync pull payload: products=%d uoms=%d balances=%d", len(pull.Products), len(pull.Uoms), len(pull.Balances))
	}

	orderID := uuid.Must(uuid.NewV7())
	offlineOrd := pos.PushOrderInput{
		ID:               orderID,
		LocationID:       storeID,
		RegisterID:       regID,
		ShiftID:          shiftID,
		ReceiptNumber:    "POS-OFF-001",
		CustomerGroup:    "RETAIL",
		IsOfflineCreated: true,
		OccurredAt:       time.Now().UTC(),
		Items: []pos.PushOrderLineInput{
			{
				ProductID:    prodID,
				ProductUomID: pcsUomID,
				QtyUom:       decimal.NewFromInt(6),
				UnitPrice:    decimal.NewFromInt(14000),
			},
		},
		Payments: []pos.PushPaymentInput{
			{
				Method:         "CASH",
				Amount:         decimal.NewFromInt(84000),
				TenderedAmount: decimal.NewFromInt(90000),
				ChangeAmount:   decimal.NewFromInt(6000),
			},
		},
	}

	for attempt := 0; attempt < 5; attempt++ {
		results, err := svc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{offlineOrd})
		if err != nil {
			t.Fatalf("sync push attempt %d failed: %v", attempt+1, err)
		}
		if len(results) != 1 {
			t.Fatalf("expected 1 push result, got %d", len(results))
		}
		if attempt == 0 && results[0].IdempotentReplay {
			t.Fatalf("first sync push must not report idempotent replay")
		}
		if attempt > 0 && !results[0].IdempotentReplay {
			t.Fatalf("repeat sync push #%d must report idempotent_replay=true", attempt+1)
		}
		if results[0].HasPriceVariance || results[0].HasStockException {
			t.Fatalf("unexpected variance/exception flags on clean order: %+v", results[0])
		}
	}

	var orderCount, ledgerCount int
	if err := adminPool.QueryRow(ctx, `SELECT COUNT(*) FROM sales_orders WHERE id=$1`, orderID).Scan(&orderCount); err != nil || orderCount != 1 {
		t.Fatalf("expected 1 sales_orders row, got %d err=%v", orderCount, err)
	}
	if err := adminPool.QueryRow(ctx, `SELECT COUNT(*) FROM stock_ledger WHERE ref_id=$1`, orderID).Scan(&ledgerCount); err != nil || ledgerCount != 1 {
		t.Fatalf("expected 1 stock_ledger row after 5 retries, got %d err=%v", ledgerCount, err)
	}

	var onHandAfterSale decimal.Decimal
	if err := adminPool.QueryRow(ctx, `SELECT qty_on_hand FROM stock_balances WHERE tenant_id=$1 AND location_id=$2 AND product_id=$3`, tenantID, storeID, prodID).Scan(&onHandAfterSale); err != nil {
		t.Fatalf("query balance after sale: %v", err)
	}
	if !onHandAfterSale.Equal(decimal.NewFromInt(18)) {
		t.Fatalf("expected 18 PCS remaining after 6 PCS sale, got %s", onHandAfterSale)
	}

	// F2-04: Underpayment must be rejected with ErrPaymentMismatch.
	if _, err := svc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{
		{
			ID:               uuid.Must(uuid.NewV7()),
			LocationID:       storeID,
			RegisterID:       regID,
			ShiftID:          shiftID,
			ReceiptNumber:    "POS-UNDER-001",
			CustomerGroup:    "RETAIL",
			IsOfflineCreated: false,
			OccurredAt:       time.Now().UTC(),
			Items:            []pos.PushOrderLineInput{{ProductID: prodID, ProductUomID: pcsUomID, QtyUom: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(14000)}},
			Payments:         []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(1), TenderedAmount: decimal.NewFromInt(1), ChangeAmount: decimal.Zero}},
		},
	}); err == nil {
		t.Fatalf("expected underpaid POS order to be rejected")
	}

	// F2-05: Opening shift on a WAREHOUSE location must be rejected.
	if _, err := svc.OpenShift(ctx, tenantID, userID, uuid.Must(uuid.NewV7()), whID, regID, decimal.Zero); err == nil {
		t.Fatalf("expected shift on WAREHOUSE / mismatched register to be rejected")
	}

	// F2-06: Online order price manipulation and future date must be rejected.
	if _, err := svc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{
		{
			ID:               uuid.Must(uuid.NewV7()),
			LocationID:       storeID,
			RegisterID:       regID,
			ShiftID:          shiftID,
			ReceiptNumber:    "POS-PRICE-001",
			CustomerGroup:    "RETAIL",
			IsOfflineCreated: false,
			OccurredAt:       time.Now().UTC(),
			Items:            []pos.PushOrderLineInput{{ProductID: prodID, ProductUomID: pcsUomID, QtyUom: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(1)}},
			Payments:         []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(1), TenderedAmount: decimal.NewFromInt(1), ChangeAmount: decimal.Zero}},
		},
	}); err == nil {
		t.Fatalf("expected online price-tampered order to be rejected")
	}

	if _, err := svc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{
		{
			ID:               uuid.Must(uuid.NewV7()),
			LocationID:       storeID,
			RegisterID:       regID,
			ShiftID:          shiftID,
			ReceiptNumber:    "POS-FUTURE-001",
			CustomerGroup:    "RETAIL",
			IsOfflineCreated: false,
			OccurredAt:       time.Now().UTC().Add(365 * 24 * time.Hour),
			Items:            []pos.PushOrderLineInput{{ProductID: prodID, ProductUomID: pcsUomID, QtyUom: decimal.NewFromInt(1), UnitPrice: decimal.NewFromInt(14000)}},
			Payments:         []pos.PushPaymentInput{{Method: "CASH", Amount: decimal.NewFromInt(14000), TenderedAmount: decimal.NewFromInt(14000), ChangeAmount: decimal.Zero}},
		},
	}); err == nil {
		t.Fatalf("expected future-dated POS order to be rejected")
	}

	// Price variance and offline oversell flagging (must still persist offline receipt).
	varianceOrderID := uuid.Must(uuid.NewV7())
	varResults, err := svc.SyncPush(ctx, tenantID, userID, []pos.PushOrderInput{
		{
			ID:               varianceOrderID,
			LocationID:       storeID,
			RegisterID:       regID,
			ShiftID:          shiftID,
			ReceiptNumber:    "POS-OFF-002",
			CustomerGroup:    "RETAIL",
			IsOfflineCreated: true,
			OccurredAt:       time.Now().UTC(),
			Items: []pos.PushOrderLineInput{
				{
					ProductID:    prodID,
					ProductUomID: pcsUomID,
					QtyUom:       decimal.NewFromInt(30),
					UnitPrice:    decimal.NewFromInt(10000),
				},
			},
			Payments: []pos.PushPaymentInput{
				{Method: "QRIS_STATIC", Amount: decimal.NewFromInt(300000), TenderedAmount: decimal.NewFromInt(300000), ChangeAmount: decimal.Zero},
			},
		},
	})
	if err != nil {
		t.Fatalf("offline variance/oversell sync failed: %v", err)
	}
	if !varResults[0].HasPriceVariance || !varResults[0].HasStockException {
		t.Fatalf("expected price variance and stock exception flags, got %+v", varResults[0])
	}

	// Set supervisor PIN and verify return with wrong PIN rejected, right PIN restores stock.
	if err := svc.SetSupervisorPIN(ctx, tenantID, userID, "99887766"); err != nil {
		t.Fatalf("set supervisor pin: %v", err)
	}
	if err := svc.ReturnOrder(ctx, tenantID, orderID, email, "00000000", "RESTOCKABLE", "Wrong PIN test"); err == nil {
		t.Fatalf("expected invalid supervisor PIN to reject return")
	}
	if err := svc.ReturnOrder(ctx, tenantID, orderID, email, "99887766", "RESTOCKABLE", "Customer changed mind"); err != nil {
		t.Fatalf("valid return order failed: %v", err)
	}

	var onHandAfterReturn decimal.Decimal
	if err := adminPool.QueryRow(ctx, `SELECT qty_on_hand FROM stock_balances WHERE tenant_id=$1 AND location_id=$2 AND product_id=$3`, tenantID, storeID, prodID).Scan(&onHandAfterReturn); err != nil {
		t.Fatalf("query balance after return: %v", err)
	}
	if !onHandAfterReturn.Equal(decimal.NewFromInt(24)) {
		t.Fatalf("expected 24 PCS restored after return, got %s", onHandAfterReturn)
	}

	// Cash movement + Blind Close Shift.
	shift, err = svc.RecordCashMovement(ctx, tenantID, shiftID, "CASH_IN", decimal.NewFromInt(100000), "Petty topup")
	if err != nil {
		t.Fatalf("cash movement: %v", err)
	}
	closedShift, err := svc.CloseShift(ctx, tenantID, shiftID, decimal.NewFromInt(650000))
	if err != nil {
		t.Fatalf("close shift: %v", err)
	}
	if closedShift.Status != "CLOSED" || closedShift.CashVariance == nil {
		t.Fatalf("expected closed shift with variance, got %+v", closedShift)
	}

	// Cross-tenant RLS isolation check.
	otherPull, err := svc.SyncPull(ctx, otherTenantID, storeID, 0)
	if err != nil {
		t.Fatalf("other tenant sync pull: %v", err)
	}
	if len(otherPull.Products) != 0 {
		t.Fatalf("RLS leak: other tenant saw %d products", len(otherPull.Products))
	}
	otherOrders, err := svc.ListRecentOrders(ctx, otherTenantID)
	if err != nil {
		t.Fatalf("other tenant list orders: %v", err)
	}
	if len(otherOrders) != 0 {
		t.Fatalf("RLS leak: other tenant saw %d orders", len(otherOrders))
	}
}
