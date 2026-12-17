-- +goose Up
-- +goose StatementBegin

-- 1. Public API Keys (SHA-256 hashed secrets, Multi-Tenant RLS enforced)
CREATE TABLE api_keys (
    id           UUID PRIMARY KEY,
    tenant_id    UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name         VARCHAR(120) NOT NULL,
    key_prefix   VARCHAR(24) NOT NULL,
    key_hash     CHAR(64) NOT NULL UNIQUE,
    scopes       TEXT[] NOT NULL DEFAULT ARRAY['inventory:read', 'catalog:read'],
    last_used_at TIMESTAMPTZ,
    revoked_at   TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_api_keys_tenant ON api_keys (tenant_id, created_at DESC);

-- 2. Outgoing Webhook Endpoints & Delivery Audit Log
CREATE TABLE webhook_endpoints (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    url         TEXT NOT NULL,
    secret      VARCHAR(128) NOT NULL,
    event_types TEXT[] NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_endpoints_tenant ON webhook_endpoints (tenant_id, created_at DESC);

CREATE TABLE webhook_deliveries (
    id              UUID PRIMARY KEY,
    tenant_id       UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    endpoint_id     UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
    outbox_event_id UUID NOT NULL REFERENCES outbox_events(id) ON DELETE CASCADE,
    event_type      VARCHAR(80) NOT NULL,
    payload         JSONB NOT NULL,
    status_code     INT,
    response_body   TEXT,
    error_message   TEXT,
    delivered_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_deliveries_tenant ON webhook_deliveries (tenant_id, delivered_at DESC);

-- 3. SaaS Billing Invoices History
CREATE TABLE billing_invoices (
    id             UUID PRIMARY KEY,
    tenant_id      UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    invoice_number VARCHAR(64) NOT NULL,
    plan_code      VARCHAR(40) NOT NULL,
    billing_cycle  VARCHAR(16) NOT NULL,
    currency       CHAR(3) NOT NULL,
    amount         NUMERIC(18,2) NOT NULL CHECK (amount >= 0),
    status         VARCHAR(20) NOT NULL CHECK (status IN ('PAID', 'PENDING', 'VOID')),
    provider       VARCHAR(20) NOT NULL,
    issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at        TIMESTAMPTZ,
    UNIQUE (tenant_id, invoice_number)
);

CREATE INDEX idx_billing_invoices_tenant ON billing_invoices (tenant_id, issued_at DESC);

-- 4. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    api_keys,
    webhook_endpoints,
    webhook_deliveries,
    billing_invoices
TO stockvera_app;

-- 5. Mandatory Row-Level Security (RLS)
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_api_keys ON api_keys
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_webhook_endpoints ON webhook_endpoints
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_webhook_deliveries ON webhook_deliveries
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE billing_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE billing_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_billing_invoices ON billing_invoices
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 6. Narrow SECURITY DEFINER Functions for Pre-Tenant API Key Lookup & Multi-Tenant Outbox Claiming
CREATE OR REPLACE FUNCTION auth_lookup_api_key(
    p_key_hash CHAR(64)
) RETURNS TABLE (
    api_key_id         UUID,
    tenant_id          UUID,
    scopes             TEXT[],
    public_api_enabled BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE api_keys k
    SET last_used_at = NOW()
    FROM tenant_entitlements te
    WHERE k.key_hash = p_key_hash
      AND k.revoked_at IS NULL
      AND te.tenant_id = k.tenant_id
    RETURNING k.id, k.tenant_id, k.scopes, te.public_api_enabled;
$$;

CREATE OR REPLACE FUNCTION outbox_claim_pending_batch(
    p_limit INT
) RETURNS TABLE (
    id          UUID,
    tenant_id   UUID,
    event_type  VARCHAR(80),
    payload     JSONB,
    retry_count INT
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    WITH claimed AS (
        SELECT oe.id
        FROM outbox_events oe
        WHERE oe.status = 'PENDING'
          AND oe.next_retry_at <= NOW()
        ORDER BY oe.created_at ASC
        LIMIT GREATEST(1, LEAST(p_limit, 100))
        FOR UPDATE SKIP LOCKED
    )
    UPDATE outbox_events target
    SET next_retry_at = NOW() + INTERVAL '30 seconds'
    FROM claimed
    WHERE target.id = claimed.id
    RETURNING target.id, target.tenant_id, target.event_type, target.payload, target.retry_count;
$$;

REVOKE ALL ON FUNCTION auth_lookup_api_key(CHAR(64)) FROM PUBLIC;
REVOKE ALL ON FUNCTION outbox_claim_pending_batch(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_lookup_api_key(CHAR(64)) TO stockvera_app;
GRANT EXECUTE ON FUNCTION outbox_claim_pending_batch(INT) TO stockvera_app;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
REVOKE EXECUTE ON FUNCTION outbox_claim_pending_batch(INT) FROM stockvera_app;
REVOKE EXECUTE ON FUNCTION auth_lookup_api_key(CHAR(64)) FROM PUBLIC;
DROP FUNCTION IF EXISTS outbox_claim_pending_batch(INT);
DROP FUNCTION IF EXISTS auth_lookup_api_key(CHAR(64));

DROP POLICY IF EXISTS tenant_isolation_billing_invoices ON billing_invoices;
DROP POLICY IF EXISTS tenant_isolation_webhook_deliveries ON webhook_deliveries;
DROP POLICY IF EXISTS tenant_isolation_webhook_endpoints ON webhook_endpoints;
DROP POLICY IF EXISTS tenant_isolation_api_keys ON api_keys;

DROP TABLE IF EXISTS billing_invoices;
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS webhook_endpoints;
DROP TABLE IF EXISTS api_keys;
-- +goose StatementEnd
