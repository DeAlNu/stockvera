-- +goose Up
-- +goose StatementBegin

-- 1. Tenants (Global-first: default_locale='en', currency='USD', Indonesian presets supported)
CREATE TABLE tenants (
    id              UUID PRIMARY KEY,
    code            VARCHAR(32) NOT NULL UNIQUE,
    name            VARCHAR(150) NOT NULL,
    default_locale  VARCHAR(10) NOT NULL DEFAULT 'en',
    currency_code   CHAR(3) NOT NULL DEFAULT 'USD',
    is_pkp          BOOLEAN NOT NULL DEFAULT FALSE,
    npwp            VARCHAR(30),
    timezone        VARCHAR(50) NOT NULL DEFAULT 'UTC',
    status          VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Module Entitlements (WMS-only, POS-only, Unified Bundle, Free Starter)
CREATE TABLE tenant_entitlements (
    tenant_id               UUID PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
    plan_code               VARCHAR(40) NOT NULL DEFAULT 'STARTER_FREE',
    wms_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    pos_enabled             BOOLEAN NOT NULL DEFAULT FALSE,
    public_api_enabled      BOOLEAN NOT NULL DEFAULT FALSE,
    max_locations           INT NOT NULL DEFAULT 1,
    max_registers           INT NOT NULL DEFAULT 1,
    max_skus                INT NOT NULL DEFAULT 250,
    max_monthly_tx          INT NOT NULL DEFAULT 300,
    history_retention_days  INT NOT NULL DEFAULT 30,
    allow_negative_stock    BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. SaaS Subscriptions & Usage Metering (Free / 14-Day Trial / Paid Modular)
CREATE TABLE tenant_subscriptions (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    plan_code           VARCHAR(40) NOT NULL,
    billing_cycle       VARCHAR(16) NOT NULL CHECK (billing_cycle IN ('MONTHLY', 'ANNUAL')),
    currency            CHAR(3) NOT NULL DEFAULT 'USD',
    status              VARCHAR(20) NOT NULL CHECK (status IN ('TRIALING', 'ACTIVE', 'PAST_DUE', 'FREE_TIER', 'CANCELLED')),
    trial_ends_at       TIMESTAMPTZ,
    current_period_end  TIMESTAMPTZ,
    grace_ends_at       TIMESTAMPTZ,
    provider            VARCHAR(20) NOT NULL DEFAULT 'STRIPE',
    provider_sub_id     VARCHAR(120),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tenant_usage_counters (
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    period_ym       CHAR(7) NOT NULL,
    sku_count       INT NOT NULL DEFAULT 0,
    tx_count        INT NOT NULL DEFAULT 0,
    api_calls_count INT NOT NULL DEFAULT 0,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, period_ym)
);

-- 4. Multi-Location Topology (Warehouses & Stores)
CREATE TABLE locations (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code                VARCHAR(32) NOT NULL,
    name                VARCHAR(120) NOT NULL,
    location_type       VARCHAR(20) NOT NULL CHECK (location_type IN ('WAREHOUSE', 'STORE')),
    receipt_locale      VARCHAR(10) NOT NULL DEFAULT 'en',
    use_bin_locations   BOOLEAN NOT NULL DEFAULT FALSE,
    address             TEXT,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, code)
);

-- 5. Users & RBAC Roles
CREATE TABLE users (
    id                  UUID PRIMARY KEY,
    tenant_id           UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email               VARCHAR(160) NOT NULL,
    full_name           VARCHAR(120) NOT NULL,
    preferred_locale    VARCHAR(10),
    password_hash       TEXT NOT NULL,
    supervisor_pin_hash TEXT,
    role_code           VARCHAR(30) NOT NULL,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, email)
);

-- 6. Reliability & Audit Foundation
CREATE TABLE idempotency_keys (
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    idem_key        UUID NOT NULL,
    request_hash    CHAR(64) NOT NULL,
    status_code     INT NOT NULL,
    response_body   JSONB NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, idem_key)
);

CREATE TABLE outbox_events (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    event_type      VARCHAR(80) NOT NULL,
    payload         JSONB NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSED', 'FAILED')),
    retry_count     INT NOT NULL DEFAULT 0,
    next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_outbox_pending ON outbox_events (next_retry_at) WHERE status = 'PENDING';

CREATE TABLE audit_logs (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    actor_id        UUID,
    action          VARCHAR(80) NOT NULL,
    entity_type     VARCHAR(50) NOT NULL,
    entity_id       UUID NOT NULL,
    before_data     JSONB,
    after_data      JSONB,
    ip_address      INET,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    tenants,
    tenant_entitlements,
    tenant_subscriptions,
    tenant_usage_counters,
    locations,
    users,
    idempotency_keys,
    outbox_events,
    audit_logs
TO stockvera_app;

-- 8. Row-Level Security (RLS) — Mandatory Defense-in-Depth
ALTER TABLE tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_tenants ON tenants
    USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE tenant_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_entitlements FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_entitlements ON tenant_entitlements
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_subscriptions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_subscriptions ON tenant_subscriptions
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE tenant_usage_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_usage_counters FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_usage_counters ON tenant_usage_counters
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_locations ON locations
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_users ON users
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_idempotency ON idempotency_keys
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE outbox_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE outbox_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_outbox ON outbox_events
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_audit_logs ON audit_logs
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS outbox_events;
DROP TABLE IF EXISTS idempotency_keys;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS locations;
DROP TABLE IF EXISTS tenant_usage_counters;
DROP TABLE IF EXISTS tenant_subscriptions;
DROP TABLE IF EXISTS tenant_entitlements;
DROP TABLE IF EXISTS tenants;
-- +goose StatementEnd
