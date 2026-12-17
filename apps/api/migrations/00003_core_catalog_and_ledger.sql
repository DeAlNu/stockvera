-- +goose Up
-- +goose StatementBegin

-- 1. Tax Profiles (Supports PMK 131/2024 11/12 DPP, Global VAT/GST, Exempt)
CREATE TABLE tax_profiles (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code            VARCHAR(30) NOT NULL,
    name            VARCHAR(80) NOT NULL,
    statutory_rate  NUMERIC(5,4) NOT NULL CHECK (statutory_rate >= 0),
    dpp_factor      NUMERIC(7,6) NOT NULL CHECK (dpp_factor > 0),
    effective_rate  NUMERIC(5,4) NOT NULL CHECK (effective_rate >= 0),
    is_inclusive    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

-- 2. Products & Multi-UoM Catalog
CREATE TABLE products (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sku               VARCHAR(64) NOT NULL,
    name              VARCHAR(200) NOT NULL,
    category_name     VARCHAR(100),
    base_uom_code     VARCHAR(20) NOT NULL,
    tax_profile_id    UUID NOT NULL REFERENCES tax_profiles(id),
    allow_decimal_qty BOOLEAN NOT NULL DEFAULT FALSE,
    track_expiry      BOOLEAN NOT NULL DEFAULT FALSE,
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    sync_seq          BIGSERIAL NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at        TIMESTAMPTZ,
    UNIQUE (tenant_id, sku)
);

CREATE INDEX idx_products_sync ON products (tenant_id, sync_seq) WHERE deleted_at IS NULL;

CREATE TABLE product_uoms (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    product_id         UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    uom_code           VARCHAR(20) NOT NULL,
    uom_name           VARCHAR(50) NOT NULL,
    conversion_to_base NUMERIC(18,4) NOT NULL CHECK (conversion_to_base > 0),
    is_base_uom        BOOLEAN NOT NULL DEFAULT FALSE,
    base_selling_price NUMERIC(18,2) NOT NULL CHECK (base_selling_price >= 0),
    is_sellable_pos    BOOLEAN NOT NULL DEFAULT TRUE,
    is_purchasable     BOOLEAN NOT NULL DEFAULT TRUE,
    sync_seq           BIGSERIAL NOT NULL,
    UNIQUE (tenant_id, product_id, uom_code)
);

CREATE TABLE product_barcodes (
    id             UUID PRIMARY KEY,
    tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    product_uom_id UUID NOT NULL REFERENCES product_uoms(id) ON DELETE CASCADE,
    barcode        VARCHAR(64) NOT NULL,
    is_primary     BOOLEAN NOT NULL DEFAULT FALSE,
    sync_seq       BIGSERIAL NOT NULL,
    UNIQUE (tenant_id, barcode)
);

CREATE INDEX idx_barcodes_lookup ON product_barcodes (tenant_id, barcode);

CREATE TABLE price_tiers (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    product_uom_id      UUID NOT NULL REFERENCES product_uoms(id) ON DELETE CASCADE,
    customer_group_code VARCHAR(30),
    min_qty             NUMERIC(18,4) NOT NULL CHECK (min_qty > 0),
    unit_price          NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    valid_from          TIMESTAMPTZ,
    valid_until         TIMESTAMPTZ,
    sync_seq            BIGSERIAL NOT NULL
);

-- 3. Unified Inventory Core (Materialized Balances + Immutable Append-Only Stock Ledger)
CREATE TABLE stock_balances (
    tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id    UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id     UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty_on_hand    NUMERIC(18,4) NOT NULL DEFAULT 0,
    qty_in_transit NUMERIC(18,4) NOT NULL DEFAULT 0,
    avg_cost       NUMERIC(18,4) NOT NULL DEFAULT 0,
    reorder_point  NUMERIC(18,4) NOT NULL DEFAULT 0,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, location_id, product_id)
);

CREATE TABLE stock_ledger (
    id               UUID PRIMARY KEY,
    tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id      UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id       UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    tx_type          VARCHAR(30) NOT NULL CHECK (
        tx_type IN ('GRN_IN', 'TRANSFER_OUT', 'TRANSFER_IN', 'TRANSFER_LOSS', 'POS_SALE', 'POS_RETURN', 'OPNAME_ADJ', 'MANUAL_ADJ')
    ),
    ref_type         VARCHAR(30) NOT NULL,
    ref_id           UUID NOT NULL,
    ref_number       VARCHAR(64) NOT NULL,
    qty_delta        NUMERIC(18,4) NOT NULL CHECK (qty_delta <> 0),
    qty_before       NUMERIC(18,4) NOT NULL,
    qty_after        NUMERIC(18,4) NOT NULL,
    unit_cost        NUMERIC(18,4) NOT NULL CHECK (unit_cost >= 0),
    total_cost_delta NUMERIC(18,2) NOT NULL,
    actor_id         UUID NOT NULL REFERENCES users(id),
    notes            TEXT,
    occurred_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ledger_tenant_loc_prod_time ON stock_ledger (tenant_id, location_id, product_id, occurred_at DESC, created_at DESC);

CREATE TABLE stock_batches (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id   UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    product_id    UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    batch_number  VARCHAR(64) NOT NULL,
    expiry_date   DATE,
    qty_remaining NUMERIC(18,4) NOT NULL DEFAULT 0,
    unit_cost     NUMERIC(18,4) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, location_id, product_id, batch_number)
);

-- 4. Grants to stockvera_app (STRICT APPEND-ONLY ON stock_ledger)
GRANT SELECT, INSERT, UPDATE, DELETE ON
    tax_profiles,
    products,
    product_uoms,
    product_barcodes,
    price_tiers,
    stock_balances,
    stock_batches
TO stockvera_app;

GRANT SELECT, INSERT ON stock_ledger TO stockvera_app;

GRANT USAGE, SELECT ON SEQUENCE
    products_sync_seq_seq,
    product_uoms_sync_seq_seq,
    product_barcodes_sync_seq_seq,
    price_tiers_sync_seq_seq
TO stockvera_app;

-- 5. Mandatory Row-Level Security (RLS) on all Phase 1 Tables
ALTER TABLE tax_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_tax_profiles ON tax_profiles
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_products ON products
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE product_uoms ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_uoms FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_product_uoms ON product_uoms
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_barcodes FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_product_barcodes ON product_barcodes
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE price_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_tiers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_price_tiers ON price_tiers
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_balances FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_balances ON stock_balances
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_ledger ON stock_ledger
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE stock_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE stock_batches FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_stock_batches ON stock_batches
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Backfill Default Tax Profiles for Existing Tenants
INSERT INTO tax_profiles (id, tenant_id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive)
SELECT gen_random_uuid(), id, 'EXEMPT', 'Tax Exempt (0%)', 0.0000, 1.000000, 0.0000, TRUE FROM tenants
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO tax_profiles (id, tenant_id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive)
SELECT gen_random_uuid(), id, 'PPN_GENERAL', 'PPN 11% Eff. (PMK 131/2024 11/12)', 0.1200, 0.916667, 0.1100, TRUE FROM tenants
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO tax_profiles (id, tenant_id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive)
SELECT gen_random_uuid(), id, 'PPN_LUXURY', 'PPN 12% Luxury / Full Rate', 0.1200, 1.000000, 0.1200, TRUE FROM tenants
ON CONFLICT (tenant_id, code) DO NOTHING;

-- 7. Update auth_bootstrap_tenant to Seed Tax Profiles Automatically for New Workspaces
CREATE OR REPLACE FUNCTION auth_bootstrap_tenant(
    p_tenant_id     UUID,
    p_tenant_code   VARCHAR,
    p_tenant_name   VARCHAR,
    p_locale        VARCHAR,
    p_currency      CHAR(3),
    p_user_id       UUID,
    p_email         VARCHAR,
    p_full_name     VARCHAR,
    p_password_hash TEXT,
    p_wh_id         UUID,
    p_store_id      UUID,
    p_sub_id        UUID
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO tenants (id, code, name, default_locale, currency_code, timezone, status)
    VALUES (p_tenant_id, LOWER(p_tenant_code), p_tenant_name, p_locale, p_currency, 'UTC', 'ACTIVE');

    INSERT INTO tenant_entitlements (
        tenant_id, plan_code, wms_enabled, pos_enabled, public_api_enabled,
        max_locations, max_registers, max_skus, max_monthly_tx, history_retention_days, allow_negative_stock
    ) VALUES (
        p_tenant_id, 'UNIFIED_TRIAL', TRUE, TRUE, TRUE,
        5, 5, 10000, 100000, 365, FALSE
    );

    INSERT INTO tenant_subscriptions (
        id, tenant_id, plan_code, billing_cycle, currency, status, trial_ends_at, provider
    ) VALUES (
        p_sub_id, p_tenant_id, 'UNIFIED_TRIAL', 'MONTHLY', p_currency, 'TRIALING', NOW() + INTERVAL '14 days', 'INTERNAL'
    );

    INSERT INTO locations (id, tenant_id, code, name, location_type, receipt_locale, use_bin_locations)
    VALUES
        (p_wh_id, p_tenant_id, 'WH-01', 'Central Warehouse', 'WAREHOUSE', p_locale, TRUE),
        (p_store_id, p_tenant_id, 'ST-01', 'Main Retail Store', 'STORE', p_locale, FALSE);

    INSERT INTO tax_profiles (id, tenant_id, code, name, statutory_rate, dpp_factor, effective_rate, is_inclusive)
    VALUES
        (gen_random_uuid(), p_tenant_id, 'EXEMPT', 'Tax Exempt (0%)', 0.0000, 1.000000, 0.0000, TRUE),
        (gen_random_uuid(), p_tenant_id, 'PPN_GENERAL', 'PPN 11% Eff. (PMK 131/2024 11/12)', 0.1200, 0.916667, 0.1100, TRUE),
        (gen_random_uuid(), p_tenant_id, 'PPN_LUXURY', 'PPN 12% Luxury / Full Rate', 0.1200, 1.000000, 0.1200, TRUE);

    INSERT INTO users (id, tenant_id, email, full_name, preferred_locale, password_hash, role_code, is_active)
    VALUES (p_user_id, p_tenant_id, LOWER(p_email), p_full_name, p_locale, p_password_hash, 'OWNER', TRUE);

    INSERT INTO user_preferences (user_id, tenant_id, theme_preset, glass_intensity, nav_shell, pos_view_mode, font_family)
    VALUES (p_user_id, p_tenant_id, 'pearl', 'balanced', 'floating_rail', 'visual_grid', 'geist');
END;
$$;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS stock_batches;
DROP TABLE IF EXISTS stock_ledger;
DROP TABLE IF EXISTS stock_balances;
DROP TABLE IF EXISTS price_tiers;
DROP TABLE IF EXISTS product_barcodes;
DROP TABLE IF EXISTS product_uoms;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS tax_profiles;
-- +goose StatementEnd
