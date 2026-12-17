package inventory_test

import (
	"context"
	"errors"
	"os"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/shopspring/decimal"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/inventory"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func setupPoolsAndTenant(t *testing.T) (adminPool, appPool *pgxpool.Pool, tenantID, userID, whID, storeID, prodID uuid.UUID) {
	t.Helper()
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live PostgreSQL integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
	}

	ctx := context.Background()
	var err error
	adminPool, err = db.NewPool(ctx, adminURL)
	if err != nil {
		t.Fatalf("connect admin pool: %v", err)
	}
	t.Cleanup(adminPool.Close)

	appPool, err = db.NewPool(ctx, appURL)
	if err != nil {
		t.Fatalf("connect app pool: %v", err)
	}
	t.Cleanup(appPool.Close)

	tenantID = uuid.Must(uuid.NewV7())
	userID = uuid.Must(uuid.NewV7())
	whID = uuid.Must(uuid.NewV7())
	storeID = uuid.Must(uuid.NewV7())
	subID := uuid.Must(uuid.NewV7())
	prodID = uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", tenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Ledger Audit Mart', 'en', 'IDR', $3, $4, 'Audit Owner', 'fakehash', $5, $6, $7)
	`, tenantID, "t-"+tenantID.String()[24:], userID, "audit@stockvera.test", whID, storeID, subID)
	if err != nil {
		t.Fatalf("bootstrap tenant: %v", err)
	}

	var taxID uuid.UUID
	if err := adminPool.QueryRow(ctx, `SELECT id FROM tax_profiles WHERE tenant_id = $1 AND code = 'PPN_GENERAL'`, tenantID).Scan(&taxID); err != nil {
		t.Fatalf("fetch tax profile: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO products (id, tenant_id, sku, name, category_name, base_uom_code, tax_profile_id)
		VALUES ($1, $2, 'MNY-1L', 'Cooking Oil 1L', 'Groceries', 'PCS', $3)
	`, prodID, tenantID, taxID)
	if err != nil {
		t.Fatalf("seed product: %v", err)
	}

	return adminPool, appPool, tenantID, userID, whID, storeID, prodID
}

// TestSevenStepZeroDriftAudit verifies exact decimal Moving WAC from docs/04-database-design.md Section 4.
func TestSevenStepZeroDriftAudit(t *testing.T) {
	_, appPool, tenantID, userID, whID, storeID, prodID := setupPoolsAndTenant(t)
	ctx := context.Background()
	svc := inventory.NewLedgerService(appPool)

	// Step 1: GRN #1 +120 PCS @ 10000 in Central WH
	res, err := svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: whID, ProductID: prodID, TxType: "GRN_IN", RefType: "GOODS_RECEIPT", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "GRN-001", QtyDelta: decimal.NewFromInt(120), IncomingUnitCost: decimal.NewFromInt(10000), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 1 GRN #1 failed: %v", err)
	}
	if !res[0].NewAvgCost.Equal(decimal.NewFromInt(10000)) {
		t.Fatalf("step 1 expected WAC 10000, got %s", res[0].NewAvgCost)
	}

	// Step 2: GRN #2 +60 PCS @ 11000 -> WAC must become 10333.3333
	res, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: whID, ProductID: prodID, TxType: "GRN_IN", RefType: "GOODS_RECEIPT", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "GRN-002", QtyDelta: decimal.NewFromInt(60), IncomingUnitCost: decimal.NewFromInt(11000), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 2 GRN #2 failed: %v", err)
	}
	expectedWAC := decimal.RequireFromString("10333.3333")
	if !res[0].NewAvgCost.Equal(expectedWAC) || !res[0].QtyAfter.Equal(decimal.NewFromInt(180)) {
		t.Fatalf("step 2 expected qty 180 & WAC %s, got qty=%s wac=%s", expectedWAC, res[0].QtyAfter, res[0].NewAvgCost)
	}

	// Step 3 & 4: Transfer Out -24 from WH, Transfer In +24 to Store A
	trfID := uuid.Must(uuid.NewV7())
	_, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: whID, ProductID: prodID, TxType: "TRANSFER_OUT", RefType: "STOCK_TRANSFER", RefID: trfID,
		RefNumber: "TRF-001", QtyDelta: decimal.NewFromInt(-24), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 3 transfer out failed: %v", err)
	}

	_, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: storeID, SourceLocationID: &whID, ProductID: prodID, TxType: "TRANSFER_IN", RefType: "STOCK_TRANSFER", RefID: trfID,
		RefNumber: "TRF-001", QtyDelta: decimal.NewFromInt(24), IncomingUnitCost: expectedWAC, OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 4 transfer in failed: %v", err)
	}

	// Step 5: POS Sale -5 in Store A
	_, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: storeID, ProductID: prodID, TxType: "POS_SALE", RefType: "SALES_ORDER", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "POS-001", QtyDelta: decimal.NewFromInt(-5), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 5 pos sale failed: %v", err)
	}

	// Step 6: POS Return +1 in Store A at original cost snapshot
	_, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: storeID, ProductID: prodID, TxType: "POS_RETURN", RefType: "SALES_RETURN", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "RET-001", QtyDelta: decimal.NewFromInt(1), IncomingUnitCost: expectedWAC, OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 6 pos return failed: %v", err)
	}

	// Step 7: Blind Opname Adjustment -2 in Store A -> final WH=156, Store=18
	_, err = svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: storeID, ProductID: prodID, TxType: "OPNAME_ADJ", RefType: "STOCK_OPNAME", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "OPN-001", QtyDelta: decimal.NewFromInt(-2), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("step 7 opname adj failed: %v", err)
	}

	err = db.WithTenantTx(ctx, appPool, tenantID, func(tx pgx.Tx) error {
		var whQty, whTransit, whWac, stQty, stWac decimal.Decimal
		if qErr := tx.QueryRow(ctx, `SELECT qty_on_hand, qty_in_transit, avg_cost FROM stock_balances WHERE location_id=$1 AND product_id=$2`, whID, prodID).
			Scan(&whQty, &whTransit, &whWac); qErr != nil {
			return qErr
		}
		if qErr := tx.QueryRow(ctx, `SELECT qty_on_hand, avg_cost FROM stock_balances WHERE location_id=$1 AND product_id=$2`, storeID, prodID).
			Scan(&stQty, &stWac); qErr != nil {
			return qErr
		}

		if !whQty.Equal(decimal.NewFromInt(156)) || !whTransit.IsZero() || !whWac.Equal(expectedWAC) {
			t.Fatalf("WH mismatch: qty=%s transit=%s wac=%s", whQty, whTransit, whWac)
		}
		if !stQty.Equal(decimal.NewFromInt(18)) || !stWac.Equal(expectedWAC) {
			t.Fatalf("Store mismatch: qty=%s wac=%s", stQty, stWac)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("verify balances: %v", err)
	}
}

// TestConcurrency50WorkersAndImmutability runs 50 simultaneous checkouts against 10 units in stock
// and verifies stock_ledger is strictly append-only and isolated by PostgreSQL RLS.
func TestConcurrency50WorkersAndImmutability(t *testing.T) {
	adminPool, appPool, tenantID, userID, _, storeID, prodID := setupPoolsAndTenant(t)
	ctx := context.Background()
	svc := inventory.NewLedgerService(appPool)

	// Seed 10 PCS into Store A
	_, err := svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
		LocationID: storeID, ProductID: prodID, TxType: "GRN_IN", RefType: "GOODS_RECEIPT", RefID: uuid.Must(uuid.NewV7()),
		RefNumber: "GRN-RACE", QtyDelta: decimal.NewFromInt(10), IncomingUnitCost: decimal.NewFromInt(10000), OccurredAt: time.Now().UTC(),
	}})
	if err != nil {
		t.Fatalf("seed 10 units failed: %v", err)
	}

	const workers = 50
	var okCount, insuffCount, otherErrCount atomic.Int32
	var wg sync.WaitGroup
	wg.Add(workers)

	for i := range workers {
		go func(idx int) {
			defer wg.Done()
			_, postErr := svc.PostMovements(ctx, tenantID, userID, []inventory.MovementInput{{
				LocationID: storeID, ProductID: prodID, TxType: "POS_SALE", RefType: "SALES_ORDER", RefID: uuid.Must(uuid.NewV7()),
				RefNumber: "RACE-" + string(rune('A'+idx%26)), QtyDelta: decimal.NewFromInt(-1), OccurredAt: time.Now().UTC(),
			}})
			if postErr == nil {
				okCount.Add(1)
				return
			}
			var insuff *inventory.InsufficientStockError
			if errors.As(postErr, &insuff) {
				insuffCount.Add(1)
				return
			}
			otherErrCount.Add(1)
			t.Logf("unexpected error in worker %d: %v", idx, postErr)
		}(i)
	}
	wg.Wait()

	if okCount.Load() != 10 || insuffCount.Load() != 40 || otherErrCount.Load() != 0 {
		t.Fatalf("concurrency invariant violated: ok=%d insuff=%d other=%d (expected 10 ok, 40 insufficient, 0 other)",
			okCount.Load(), insuffCount.Load(), otherErrCount.Load())
	}

	// Verify append-only grant + RLS isolation against a second tenant.
	otherTenant := uuid.Must(uuid.NewV7())
	otherUser := uuid.Must(uuid.NewV7())
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id = $1", otherTenant)
	})
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Tenant Two', 'en', 'USD', $3, 't2@test.local', 'Two', 'h', $4, $5, $6)
	`, otherTenant, "t2-"+otherTenant.String()[24:], otherUser, uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("seed second tenant: %v", err)
	}

	err = db.WithTenantTx(ctx, appPool, tenantID, func(tx pgx.Tx) error {
		var qtyAfter decimal.Decimal
		if qErr := tx.QueryRow(ctx, `SELECT qty_on_hand FROM stock_balances WHERE location_id=$1 AND product_id=$2`, storeID, prodID).Scan(&qtyAfter); qErr != nil {
			return qErr
		}
		if !qtyAfter.IsZero() {
			t.Fatalf("expected 0 remaining stock after 10/50 sales, got %s", qtyAfter)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("verify tenant balances: %v", err)
	}

	var updErr error
	_ = db.WithTenantTx(ctx, appPool, tenantID, func(tx pgx.Tx) error {
		_, updErr = tx.Exec(ctx, `UPDATE stock_ledger SET qty_delta = 999 WHERE product_id = $1`, prodID)
		return updErr
	})
	if updErr == nil {
		t.Fatalf("security violation: stockvera_app must not be allowed to UPDATE stock_ledger")
	}

	err = db.WithTenantTx(ctx, appPool, otherTenant, func(tx pgx.Tx) error {
		var leaked int
		if qErr := tx.QueryRow(ctx, `SELECT COUNT(*) FROM stock_ledger WHERE product_id = $1`, prodID).Scan(&leaked); qErr != nil {
			return qErr
		}
		if leaked != 0 {
			t.Fatalf("RLS leak: tenant 2 observed %d stock_ledger rows from tenant 1", leaked)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("verify RLS tenant isolation: %v", err)
	}
}
