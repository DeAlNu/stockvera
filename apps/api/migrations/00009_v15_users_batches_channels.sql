-- +goose Up
-- +goose StatementBegin

-- 1. FEFO Batch / Lot & Expiry Tracking (Multi-Tenant Isolated via RLS)
CREATE TABLE inventory_batches (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id   UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id    UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    batch_number  VARCHAR(64) NOT NULL,
    expiry_date   DATE NOT NULL,
    qty_remaining NUMERIC(18,4) NOT NULL CHECK (qty_remaining >= 0),
    unit_cost     NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
    received_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, location_id, product_id, batch_number)
);

CREATE INDEX idx_inventory_batches_fefo ON inventory_batches (tenant_id, location_id, product_id, expiry_date ASC)
    WHERE qty_remaining > 0;

-- 2. Omnichannel Marketplace Connections, SKU Mappings & Sync Logs
CREATE TABLE channel_connections (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel_code     VARCHAR(32) NOT NULL CHECK (channel_code IN ('SHOPEE', 'TOKOPEDIA', 'TIKTOK_SHOP', 'WOOCOMMERCE')),
    shop_name        VARCHAR(140) NOT NULL,
    shop_external_id VARCHAR(80) NOT NULL,
    sync_location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    auto_sync_stock  BOOLEAN NOT NULL DEFAULT TRUE,
    buffer_qty       NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (buffer_qty >= 0),
    status           VARCHAR(20) NOT NULL DEFAULT 'CONNECTED' CHECK (status IN ('CONNECTED', 'PAUSED')),
    last_synced_at   TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, channel_code, shop_external_id)
);

CREATE TABLE channel_sku_mappings (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    connection_id    UUID NOT NULL REFERENCES channel_connections(id) ON DELETE CASCADE,
    product_id       UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    external_item_id VARCHAR(80) NOT NULL,
    external_sku     VARCHAR(80) NOT NULL,
    last_pushed_qty  NUMERIC(18,4) NOT NULL DEFAULT 0,
    last_synced_at   TIMESTAMPTZ,
    UNIQUE (tenant_id, connection_id, product_id)
);

CREATE TABLE channel_sync_logs (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    connection_id UUID NOT NULL REFERENCES channel_connections(id) ON DELETE CASCADE,
    direction     VARCHAR(20) NOT NULL CHECK (direction IN ('PUSH_STOCK', 'PULL_ORDER')),
    items_synced  INT NOT NULL DEFAULT 0,
    status        VARCHAR(20) NOT NULL CHECK (status IN ('SUCCESS', 'PARTIAL', 'FAILED')),
    summary       TEXT NOT NULL,
    synced_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    inventory_batches,
    channel_connections,
    channel_sku_mappings,
    channel_sync_logs
TO stockvera_app;

-- 4. Mandatory Row-Level Security (RLS)
ALTER TABLE inventory_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_inventory_batches ON inventory_batches
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE channel_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_connections FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_channel_connections ON channel_connections
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE channel_sku_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_sku_mappings FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_channel_sku_mappings ON channel_sku_mappings
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE channel_sync_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE channel_sync_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_channel_sync_logs ON channel_sync_logs
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP POLICY IF EXISTS tenant_isolation_channel_sync_logs ON channel_sync_logs;
DROP POLICY IF EXISTS tenant_isolation_channel_sku_mappings ON channel_sku_mappings;
DROP POLICY IF EXISTS tenant_isolation_channel_connections ON channel_connections;
DROP POLICY IF EXISTS tenant_isolation_inventory_batches ON inventory_batches;

DROP TABLE IF EXISTS channel_sync_logs;
DROP TABLE IF EXISTS channel_sku_mappings;
DROP TABLE IF EXISTS channel_connections;
DROP TABLE IF EXISTS inventory_batches;
-- +goose StatementEnd
