package db_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestPostgresRLSTenantIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live RLS integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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

	// Verify stockvera_app is strictly non-superuser and cannot bypass RLS.
	var isSuper, bypassRLS bool
	err = adminPool.QueryRow(ctx, `
		SELECT rolsuper, rolbypassrls
		FROM pg_roles
		WHERE rolname = 'stockvera_app'
	`).Scan(&isSuper, &bypassRLS)
	if err != nil {
		t.Fatalf("inspect stockvera_app role: %v", err)
	}
	if isSuper || bypassRLS {
		t.Fatalf("security violation: stockvera_app must not have SUPERUSER (%v) or BYPASSRLS (%v)", isSuper, bypassRLS)
	}

	tenantA := uuid.Must(uuid.NewV7())
	tenantB := uuid.Must(uuid.NewV7())
	locA := uuid.Must(uuid.NewV7())
	locB := uuid.Must(uuid.NewV7())

	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantA, tenantB)
	})

	// Seed Tenant A and Tenant B via admin connection.
	_, err = adminPool.Exec(ctx, `
		INSERT INTO tenants (id, code, name, default_locale, currency_code)
		VALUES
			($1, $2, 'Tenant Alpha', 'en', 'USD'),
			($3, $4, 'Tenant Beta', 'id', 'IDR')
	`, tenantA, "TA-"+tenantA.String()[24:], tenantB, "TB-"+tenantB.String()[24:])
	if err != nil {
		t.Fatalf("seed tenants: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO locations (id, tenant_id, code, name, location_type, receipt_locale)
		VALUES
			($1, $2, 'WH-A', 'Alpha Warehouse', 'WAREHOUSE', 'en'),
			($3, $4, 'ST-B', 'Beta Store', 'STORE', 'id')
	`, locA, tenantA, locB, tenantB)
	if err != nil {
		t.Fatalf("seed locations: %v", err)
	}

	// 1. Fail-closed check: querying without app.current_tenant_id must return 0 rows.
	var unauthenticatedCount int
	if err := appPool.QueryRow(ctx, "SELECT COUNT(*) FROM locations").Scan(&unauthenticatedCount); err != nil {
		t.Fatalf("query without tenant context: %v", err)
	}
	if unauthenticatedCount != 0 {
		t.Fatalf("expected 0 rows without tenant context, got %d", unauthenticatedCount)
	}

	// 2. Scoped query for Tenant A (even without WHERE tenant_id = ...) must see ONLY Tenant A's location.
	err = db.WithTenantTx(ctx, appPool, tenantA, func(tx pgx.Tx) error {
		var count int
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM locations").Scan(&count); err != nil {
			return err
		}
		if count != 1 {
			t.Fatalf("expected exactly 1 visible location for Tenant A, got %d", count)
		}

		var visibleID uuid.UUID
		if err := tx.QueryRow(ctx, "SELECT id FROM locations").Scan(&visibleID); err != nil {
			return err
		}
		if visibleID != locA {
			t.Fatalf("expected location %s, got %s", locA, visibleID)
		}

		// 3. Cross-tenant mutation attempt against Tenant B's location must affect 0 rows.
		tag, err := tx.Exec(ctx, "UPDATE locations SET name = 'HACKED' WHERE id = $1", locB)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 0 {
			t.Fatalf("cross-tenant update leaked! rows affected: %d", tag.RowsAffected())
		}

		// 4. Phase 0B tables (user_preferences & refresh_tokens) must also enforce strict RLS.
		var prefCount, tokenCount int
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM user_preferences WHERE tenant_id = $1", tenantB).Scan(&prefCount); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, "SELECT COUNT(*) FROM refresh_tokens WHERE tenant_id = $1", tenantB).Scan(&tokenCount); err != nil {
			return err
		}
		if prefCount != 0 || tokenCount != 0 {
			t.Fatalf("expected 0 cross-tenant rows for Tenant B auth/pref tables, got prefs=%d tokens=%d", prefCount, tokenCount)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("WithTenantTx(TenantA): %v", err)
	}
}
