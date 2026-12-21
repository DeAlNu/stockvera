package team_test

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/team"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestTeamRBACQuotaAndRLSIsolation(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live team integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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
	ownerID := uuid.Must(uuid.NewV7())
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenantID, otherTenantID)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Team Mart', 'en', 'IDR', $3, $4, 'Owner', 'hash', $5, $6, $7)
	`, tenantID, "t5-"+tenantID.String()[24:], ownerID, "owner-"+tenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Other Team', 'en', 'USD', $3, $4, 'Other', 'hash', $5, $6, $7)
	`, otherTenantID, "t5o-"+otherTenantID.String()[24:], uuid.Must(uuid.NewV7()), "other-"+otherTenantID.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	svc := team.NewService(appPool)
	cashier, err := svc.CreateUser(ctx, tenantID, team.CreateMemberInput{
		Email:           "cashier@teammart.test",
		FullName:        "Counter Cashier",
		RoleCode:        "CASHIER",
		Password:        "StrongPass123!",
		SupervisorPIN:   "88776655",
		PreferredLocale: "id",
	})
	if err != nil || !cashier.HasSupervisorPIN || cashier.RoleCode != "CASHIER" {
		t.Fatalf("create cashier failed: %+v err=%v", cashier, err)
	}

	if _, err := svc.UpdateUser(ctx, tenantID, ownerID, ownerID, "CASHIER", true); !errors.Is(err, team.ErrSelfModifyBlocked) {
		t.Fatalf("expected self demote to fail with ErrSelfModifyBlocked, got %v", err)
	}

	updated, err := svc.UpdateUser(ctx, tenantID, ownerID, cashier.ID, "MANAGER", true)
	if err != nil || updated.RoleCode != "MANAGER" {
		t.Fatalf("promote cashier failed: %+v err=%v", updated, err)
	}

	// F2-03: Manager must NOT be allowed to demote OWNER or create an OWNER account.
	if _, err := svc.UpdateUser(ctx, tenantID, cashier.ID, ownerID, "CASHIER", true); !errors.Is(err, team.ErrRoleHierarchyViolation) {
		t.Fatalf("expected Manager demoting OWNER to fail with ErrRoleHierarchyViolation, got %v", err)
	}
	if _, err := svc.CreateUser(ctx, tenantID, team.CreateMemberInput{
		ActorRole: "MANAGER",
		Email:     "rogue@teammart.test",
		FullName:  "Rogue Owner",
		RoleCode:  "OWNER",
		Password:  "StrongPass123!",
	}); !errors.Is(err, team.ErrRoleHierarchyViolation) {
		t.Fatalf("expected Manager creating OWNER to fail with ErrRoleHierarchyViolation, got %v", err)
	}

	otherMembers, _, _, err := svc.ListUsers(ctx, otherTenantID)
	if err != nil || len(otherMembers) != 1 {
		t.Fatalf("RLS leak or unexpected count on other tenant: len=%d err=%v", len(otherMembers), err)
	}
}
