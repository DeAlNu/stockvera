-- +goose Up
-- +goose StatementBegin

-- 1. POS Registers (Cashier Terminals per Store Location)
CREATE TABLE registers (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
    code        VARCHAR(32) NOT NULL,
    name        VARCHAR(80) NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, location_id, code)
);

-- 2. Cashier Shifts (Blind Close Support)
CREATE TABLE pos_shifts (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id         UUID NOT NULL REFERENCES locations(id),
    register_id         UUID NOT NULL REFERENCES registers(id),
    cashier_id          UUID NOT NULL REFERENCES users(id),
    status              VARCHAR(20) NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
    opening_cash        NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (opening_cash >= 0),
    expected_cash       NUMERIC(18,2) NOT NULL DEFAULT 0,
    actual_cash_counted NUMERIC(18,2),
    cash_variance       NUMERIC(18,2),
    opened_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at           TIMESTAMPTZ
);

CREATE INDEX idx_pos_shifts_register ON pos_shifts (tenant_id, register_id, status);

CREATE TABLE shift_cash_movements (
    id            UUID PRIMARY KEY,
    tenant_id     UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    shift_id      UUID NOT NULL REFERENCES pos_shifts(id) ON DELETE CASCADE,
    movement_type VARCHAR(20) NOT NULL CHECK (movement_type IN ('CASH_IN', 'CASH_OUT')),
    amount        NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    reason        TEXT NOT NULL,
    occurred_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Sales Orders, Line Items, Split Payments & Returns (UUIDv7 Idempotent Offline-First)
CREATE TABLE sales_orders (
    id                   UUID PRIMARY KEY,
    tenant_id            UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id          UUID NOT NULL REFERENCES locations(id),
    register_id          UUID NOT NULL REFERENCES registers(id),
    shift_id             UUID NOT NULL REFERENCES pos_shifts(id),
    receipt_number       VARCHAR(64) NOT NULL,
    cashier_id           UUID NOT NULL REFERENCES users(id),
    status               VARCHAR(20) NOT NULL CHECK (
        status IN ('COMPLETED', 'VOIDED', 'PARTIALLY_RETURNED', 'RETURNED')
    ),
    subtotal_amount      NUMERIC(18,2) NOT NULL,
    discount_amount      NUMERIC(18,2) NOT NULL DEFAULT 0,
    dpp_amount           NUMERIC(18,2) NOT NULL DEFAULT 0,
    dpp_other_val_amount NUMERIC(18,2) NOT NULL DEFAULT 0,
    tax_amount           NUMERIC(18,2) NOT NULL DEFAULT 0,
    rounding_amount      NUMERIC(18,2) NOT NULL DEFAULT 0,
    grand_total          NUMERIC(18,2) NOT NULL,
    is_offline_created   BOOLEAN NOT NULL DEFAULT FALSE,
    has_stock_exception  BOOLEAN NOT NULL DEFAULT FALSE,
    has_price_variance   BOOLEAN NOT NULL DEFAULT FALSE,
    occurred_at          TIMESTAMPTZ NOT NULL,
    synced_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, receipt_number)
);

CREATE INDEX idx_sales_tenant_loc_time ON sales_orders (tenant_id, location_id, occurred_at DESC);

CREATE TABLE sales_order_items (
    id                 UUID PRIMARY KEY,
    tenant_id          UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sales_order_id     UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    product_id         UUID NOT NULL REFERENCES products(id),
    product_uom_id     UUID NOT NULL REFERENCES product_uoms(id),
    qty_uom            NUMERIC(18,4) NOT NULL CHECK (qty_uom > 0),
    conversion_to_base NUMERIC(18,4) NOT NULL CHECK (conversion_to_base > 0),
    qty_base           NUMERIC(18,4) NOT NULL CHECK (qty_base > 0),
    unit_price         NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
    discount_amount    NUMERIC(18,2) NOT NULL DEFAULT 0,
    tax_amount         NUMERIC(18,2) NOT NULL DEFAULT 0,
    line_total         NUMERIC(18,2) NOT NULL CHECK (line_total >= 0),
    cogs_unit_amount   NUMERIC(18,4) NOT NULL DEFAULT 0
);

CREATE TABLE sales_payments (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sales_order_id  UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    method          VARCHAR(30) NOT NULL CHECK (
        method IN ('CASH', 'QRIS_DYNAMIC', 'QRIS_STATIC', 'CARD_EDC', 'BANK_TRANSFER', 'CREDIT_TERMS')
    ),
    amount          NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
    tendered_amount NUMERIC(18,2) NOT NULL CHECK (tendered_amount >= 0),
    change_amount   NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
    external_ref    VARCHAR(100),
    paid_at         TIMESTAMPTZ NOT NULL
);

CREATE TABLE sales_returns (
    id                UUID PRIMARY KEY,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sales_order_id    UUID NOT NULL REFERENCES sales_orders(id),
    return_number     VARCHAR(64) NOT NULL,
    supervisor_id     UUID NOT NULL REFERENCES users(id),
    total_refund      NUMERIC(18,2) NOT NULL CHECK (total_refund >= 0),
    restock_condition VARCHAR(20) NOT NULL CHECK (restock_condition IN ('RESTOCKABLE', 'DAMAGED')),
    reason            TEXT NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, return_number)
);

-- 4. Dynamic QRIS Payment Intents (Sandbox + Midtrans/Xendit Webhook / SSE Ready)
CREATE TABLE qris_intents (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    location_id UUID NOT NULL REFERENCES locations(id),
    amount      NUMERIC(18,2) NOT NULL CHECK (amount > 0),
    qr_payload  TEXT NOT NULL,
    status      VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'PAID', 'EXPIRED')),
    external_ref VARCHAR(100),
    expires_at  TIMESTAMPTZ NOT NULL,
    paid_at     TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    registers,
    pos_shifts,
    shift_cash_movements,
    sales_orders,
    sales_order_items,
    sales_payments,
    sales_returns,
    qris_intents
TO stockvera_app;

-- 6. Mandatory Row-Level Security (RLS) on all 8 POS Tables
ALTER TABLE registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE registers FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_registers ON registers
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE pos_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_shifts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_pos_shifts ON pos_shifts
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE shift_cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE shift_cash_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_shift_cash_movements ON shift_cash_movements
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_orders FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_sales_orders ON sales_orders
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_sales_order_items ON sales_order_items
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE sales_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_payments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_sales_payments ON sales_payments
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE sales_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_sales_returns ON sales_returns
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE qris_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE qris_intents FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_qris_intents ON qris_intents
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 7. Seed Default Register REG-01 for Existing STORE Locations
INSERT INTO registers (id, tenant_id, location_id, code, name)
SELECT gen_random_uuid(), tenant_id, id, 'REG-01', 'Main Counter #01'
FROM locations
WHERE location_type = 'STORE'
ON CONFLICT (tenant_id, location_id, code) DO NOTHING;

-- 8. Update auth_bootstrap_tenant to Also Seed Default Register REG-01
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

    INSERT INTO registers (id, tenant_id, location_id, code, name)
    VALUES (gen_random_uuid(), p_tenant_id, p_store_id, 'REG-01', 'Main Counter #01');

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
DROP TABLE IF EXISTS qris_intents;
DROP TABLE IF EXISTS sales_returns;
DROP TABLE IF EXISTS sales_payments;
DROP TABLE IF EXISTS sales_order_items;
DROP TABLE IF EXISTS sales_orders;
DROP TABLE IF EXISTS shift_cash_movements;
DROP TABLE IF EXISTS pos_shifts;
DROP TABLE IF EXISTS registers;
-- +goose StatementEnd
