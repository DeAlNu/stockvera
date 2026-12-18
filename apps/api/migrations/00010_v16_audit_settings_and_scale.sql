-- +goose Up
-- +goose StatementBegin

-- 1. Staff Activity Audit Logs (Owner-monitored, append-heavy, periodically archived)
CREATE TABLE staff_activity_logs (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    actor_name    TEXT NOT NULL DEFAULT '',
    actor_email   TEXT NOT NULL DEFAULT '',
    actor_role    TEXT NOT NULL DEFAULT '',
    action        TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id   TEXT NOT NULL DEFAULT '',
    summary       TEXT NOT NULL,
    metadata      JSONB NOT NULL DEFAULT '{}'::jsonb,
    ip_address    TEXT NOT NULL DEFAULT '',
    occurred_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_staff_activity_tenant_time
    ON staff_activity_logs (tenant_id, occurred_at DESC, id DESC);
CREATE INDEX idx_staff_activity_tenant_actor
    ON staff_activity_logs (tenant_id, actor_user_id, occurred_at DESC);
CREATE INDEX idx_staff_activity_tenant_action
    ON staff_activity_logs (tenant_id, action, occurred_at DESC);

-- 2. Periodic Staff Activity Archives (keeps active staff_activity_logs table lean)
CREATE TABLE staff_activity_archives (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period_start        TIMESTAMPTZ NOT NULL,
    period_end          TIMESTAMPTZ NOT NULL,
    record_count        INT NOT NULL,
    summary_by_action   JSONB NOT NULL DEFAULT '{}'::jsonb,
    summary_by_actor    JSONB NOT NULL DEFAULT '{}'::jsonb,
    archived_entries    JSONB NOT NULL DEFAULT '[]'::jsonb,
    archived_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    archived_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_staff_activity_archives_tenant_period
    ON staff_activity_archives (tenant_id, period_end DESC);

-- 3. Tenant-wide Workspace, UX, Threshold, and Archival Settings
CREATE TABLE tenant_settings (
    tenant_id                   UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    default_forms_expanded      BOOLEAN NOT NULL DEFAULT FALSE,
    search_debounce_ms          INT NOT NULL DEFAULT 350 CHECK (search_debounce_ms BETWEEN 150 AND 1500),
    default_page_size           INT NOT NULL DEFAULT 25 CHECK (default_page_size BETWEEN 10 AND 100),
    audit_auto_archive_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
    audit_archive_interval_days INT NOT NULL DEFAULT 7 CHECK (audit_archive_interval_days BETWEEN 1 AND 90),
    audit_retention_days        INT NOT NULL DEFAULT 90 CHECK (audit_retention_days BETWEEN 7 AND 3650),
    show_billing_nav            BOOLEAN NOT NULL DEFAULT FALSE,
    low_stock_warn_pct          INT NOT NULL DEFAULT 150 CHECK (low_stock_warn_pct BETWEEN 100 AND 500),
    expiry_warn_days            INT NOT NULL DEFAULT 30 CHECK (expiry_warn_days BETWEEN 7 AND 180),
    expiry_critical_days        INT NOT NULL DEFAULT 7 CHECK (expiry_critical_days BETWEEN 1 AND 30),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Per-User Onboarding Tour & Customizable Dashboard Layout Preferences
ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS dashboard_config JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 5. Grants & Mandatory Row-Level Security (RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON
    staff_activity_logs,
    staff_activity_archives,
    tenant_settings
TO stockvera_app;

ALTER TABLE staff_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_activity_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_staff_activity_logs ON staff_activity_logs
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE staff_activity_archives ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_activity_archives FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_staff_activity_archives ON staff_activity_archives
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE tenant_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_tenant_settings ON tenant_settings
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. SECURITY DEFINER Worker Helper to Enumerate Auto-Archive Tenants Safely Under RLS
CREATE OR REPLACE FUNCTION audit_list_auto_archive_tenants()
RETURNS TABLE(tenant_id UUID, interval_days INT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT t.id AS tenant_id,
           COALESCE(ts.audit_archive_interval_days, 7) AS interval_days
    FROM tenants t
    LEFT JOIN tenant_settings ts ON ts.tenant_id = t.id
    WHERE COALESCE(ts.audit_auto_archive_enabled, TRUE) = TRUE;
$$;

GRANT EXECUTE ON FUNCTION audit_list_auto_archive_tenants() TO stockvera_app;

-- 7. Scale Composite Indexes for Server-Side Search, Sorting, Pagination & Dashboard Analytics
CREATE INDEX IF NOT EXISTS idx_products_tenant_cat_name
    ON products (tenant_id, category_name, name)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_tenant_sku_lower
    ON products (tenant_id, LOWER(sku))
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_stock_ledger_tenant_type_time
    ON stock_ledger (tenant_id, tx_type, occurred_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_balances_tenant_loc_qty
    ON stock_balances (tenant_id, location_id, qty_on_hand);

CREATE INDEX IF NOT EXISTS idx_sales_orders_tenant_completed
    ON sales_orders (tenant_id, status, occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_inventory_batches_tenant_fefo
    ON inventory_batches (tenant_id, expiry_date ASC)
    WHERE qty_remaining > 0;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP INDEX IF EXISTS idx_inventory_batches_tenant_fefo;
DROP INDEX IF EXISTS idx_sales_orders_tenant_completed;
DROP INDEX IF EXISTS idx_stock_balances_tenant_loc_qty;
DROP INDEX IF EXISTS idx_stock_ledger_tenant_type_time;
DROP INDEX IF EXISTS idx_products_tenant_sku_lower;
DROP INDEX IF EXISTS idx_products_tenant_cat_name;

DROP FUNCTION IF EXISTS audit_list_auto_archive_tenants();

DROP POLICY IF EXISTS tenant_isolation_tenant_settings ON tenant_settings;
DROP POLICY IF EXISTS tenant_isolation_staff_activity_archives ON staff_activity_archives;
DROP POLICY IF EXISTS tenant_isolation_staff_activity_logs ON staff_activity_logs;

ALTER TABLE user_preferences DROP COLUMN IF EXISTS dashboard_config;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS onboarding_completed;

DROP TABLE IF EXISTS tenant_settings;
DROP TABLE IF EXISTS staff_activity_archives;
DROP TABLE IF EXISTS staff_activity_logs;
-- +goose StatementEnd
