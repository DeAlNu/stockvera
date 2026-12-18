package audit_test

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"

	"github.com/DeAlNu/stockvera/apps/api/internal/core/audit"
	"github.com/DeAlNu/stockvera/apps/api/internal/platform/db"
)

func TestAuditLogPaginationRLSAndArchival(t *testing.T) {
	adminURL := os.Getenv("TEST_DB_ADMIN_URL")
	appURL := os.Getenv("TEST_DB_APP_URL")
	if adminURL == "" || appURL == "" {
		t.Skip("skipping live audit integration test: TEST_DB_ADMIN_URL and TEST_DB_APP_URL must be set")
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

	tenant1 := uuid.Must(uuid.NewV7())
	tenant2 := uuid.Must(uuid.NewV7())
	owner1 := uuid.Must(uuid.NewV7())
	owner2 := uuid.Must(uuid.NewV7())
	t.Cleanup(func() {
		_, _ = adminPool.Exec(ctx, "DELETE FROM tenants WHERE id IN ($1, $2)", tenant1, tenant2)
	})

	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Audit Mart 1', 'id', 'IDR', $3, $4, 'Owner Audit 1', 'hash', $5, $6, $7)
	`, tenant1, "au1-"+tenant1.String()[24:], owner1, "o1-"+tenant1.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 1: %v", err)
	}
	_, err = adminPool.Exec(ctx, `
		SELECT auth_bootstrap_tenant($1, $2, 'Audit Mart 2', 'en', 'USD', $3, $4, 'Owner Audit 2', 'hash', $5, $6, $7)
	`, tenant2, "au2-"+tenant2.String()[24:], owner2, "o2-"+tenant2.String()[24:]+"@stockvera.test", uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()), uuid.Must(uuid.NewV7()))
	if err != nil {
		t.Fatalf("bootstrap tenant 2: %v", err)
	}

	svc := audit.NewService(appPool)
	for i := 0; i < 3; i++ {
		if err := svc.Log(ctx, tenant1, audit.EntryInput{
			ActorUserID:  &owner1,
			ActorName:    "Owner Audit 1",
			ActorEmail:   "o1@stockvera.test",
			ActorRole:    "OWNER",
			Action:       "PRODUCT_CREATE",
			ResourceType: "product",
			Summary:      "Created catalog item",
		}); err != nil {
			t.Fatalf("log tenant1 #%d: %v", i, err)
		}
	}

	if err := svc.Log(ctx, tenant2, audit.EntryInput{
		ActorUserID:  &owner2,
		ActorName:    "Owner Audit 2",
		ActorEmail:   "o2@stockvera.test",
		ActorRole:    "OWNER",
		Action:       "WMS_GRN_POST",
		ResourceType: "goods_receipt",
		Summary:      "Posted tenant2 GRN",
	}); err != nil {
		t.Fatalf("log tenant2: %v", err)
	}

	page1, err := svc.ListLogs(ctx, tenant1, audit.LogFilter{Page: 1, PageSize: 2, SortBy: "action", SortDir: "asc"})
	if err != nil {
		t.Fatalf("list logs tenant1: %v", err)
	}
	if page1.Total != 3 || len(page1.Items) != 2 || page1.TotalPages != 2 {
		t.Fatalf("unexpected tenant1 page1: %+v", page1)
	}

	pageT2, err := svc.ListLogs(ctx, tenant2, audit.LogFilter{Page: 1, PageSize: 10})
	if err != nil || pageT2.Total != 1 || pageT2.Items[0].Action != "WMS_GRN_POST" {
		t.Fatalf("unexpected tenant2 isolation page: %+v err=%v", pageT2, err)
	}

	// Archive all active logs for tenant1 (olderThanDays = 0).
	arch, err := svc.ArchiveOlderThan(ctx, tenant1, &owner1, 0)
	if err != nil {
		t.Fatalf("archive tenant1: %v", err)
	}
	if arch.RecordCount != 3 || arch.SummaryByAction["PRODUCT_CREATE"] != 3 {
		t.Fatalf("unexpected archive summary: %+v", arch)
	}

	afterArchive, err := svc.ListLogs(ctx, tenant1, audit.LogFilter{Page: 1, PageSize: 10})
	if err != nil || afterArchive.Total != 0 {
		t.Fatalf("expected 0 active logs after full archive, got %+v err=%v", afterArchive, err)
	}

	detail, err := svc.GetArchive(ctx, tenant1, arch.ID)
	if err != nil || len(detail.ArchivedEntries) != 3 {
		t.Fatalf("expected 3 entries inside archive detail, got %d err=%v", len(detail.ArchivedEntries), err)
	}
}
