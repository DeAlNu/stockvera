-- +goose Up
-- +goose StatementBegin

-- 1. Guardrailed User Appearance Preferences (Multi-Tenant Isolated via RLS)
CREATE TABLE user_preferences (
    user_id           UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    tenant_id         UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    theme_preset      VARCHAR(24) NOT NULL DEFAULT 'pearl'
        CHECK (theme_preset IN ('pearl', 'ceramic', 'arctic', 'smoked', 'winter')),
    glass_intensity   VARCHAR(24) NOT NULL DEFAULT 'balanced'
        CHECK (glass_intensity IN ('subtle', 'balanced', 'deep', 'solid_eco')),
    nav_shell         VARCHAR(24) NOT NULL DEFAULT 'floating_rail'
        CHECK (nav_shell IN ('floating_rail', 'top_pill')),
    pos_view_mode     VARCHAR(24) NOT NULL DEFAULT 'visual_grid'
        CHECK (pos_view_mode IN ('visual_grid', 'compact_list', 'large_tiles', 'dense_table')),
    font_family       VARCHAR(24) NOT NULL DEFAULT 'geist'
        CHECK (font_family IN ('geist', 'inter', 'plus_jakarta', 'ibm_plex')),
    custom_accent_hex CHAR(7),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_custom_accent_hex CHECK (
        custom_accent_hex IS NULL OR custom_accent_hex ~ '^#[0-9A-Fa-f]{6}$'
    )
);

-- 2. Refresh Tokens (Opaque hashed session tokens, Multi-Tenant Isolated via RLS)
CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY,
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  CHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (tenant_id, user_id);

-- 3. Grants for non-superuser role stockvera_app
GRANT SELECT, INSERT, UPDATE, DELETE ON
    user_preferences,
    refresh_tokens
TO stockvera_app;

-- 4. Row-Level Security (RLS)
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_user_preferences ON user_preferences
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_refresh_tokens ON refresh_tokens
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

-- 5. Narrow SECURITY DEFINER Functions for Pre-Tenant Auth Bootstrap & Lookup
-- These allow stockvera_app (NOSUPERUSER NOBYPASSRLS) to register/authenticate safely
-- without relaxing RLS policies on tenant-scoped tables.

CREATE OR REPLACE FUNCTION auth_lookup_user(
    p_tenant_code VARCHAR,
    p_email VARCHAR
) RETURNS TABLE (
    user_id          UUID,
    tenant_id        UUID,
    tenant_code      VARCHAR,
    tenant_name      VARCHAR,
    email            VARCHAR,
    full_name        VARCHAR,
    role_code        VARCHAR,
    preferred_locale VARCHAR,
    password_hash    TEXT,
    is_active        BOOLEAN
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        u.id,
        t.id,
        t.code,
        t.name,
        u.email,
        u.full_name,
        u.role_code,
        COALESCE(u.preferred_locale, t.default_locale),
        u.password_hash,
        u.is_active
    FROM users u
    JOIN tenants t ON t.id = u.tenant_id
    WHERE LOWER(t.code) = LOWER(p_tenant_code)
      AND LOWER(u.email) = LOWER(p_email)
      AND t.status = 'ACTIVE'
    LIMIT 1;
$$;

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

    INSERT INTO users (id, tenant_id, email, full_name, preferred_locale, password_hash, role_code, is_active)
    VALUES (p_user_id, p_tenant_id, LOWER(p_email), p_full_name, p_locale, p_password_hash, 'OWNER', TRUE);

    INSERT INTO user_preferences (user_id, tenant_id, theme_preset, glass_intensity, nav_shell, pos_view_mode, font_family)
    VALUES (p_user_id, p_tenant_id, 'pearl', 'balanced', 'floating_rail', 'visual_grid', 'geist');
END;
$$;

REVOKE ALL ON FUNCTION auth_lookup_user(VARCHAR, VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_lookup_user(VARCHAR, VARCHAR) TO stockvera_app;

REVOKE ALL ON FUNCTION auth_bootstrap_tenant(UUID, VARCHAR, VARCHAR, VARCHAR, CHAR, UUID, VARCHAR, VARCHAR, TEXT, UUID, UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_bootstrap_tenant(UUID, VARCHAR, VARCHAR, VARCHAR, CHAR, UUID, VARCHAR, VARCHAR, TEXT, UUID, UUID, UUID) TO stockvera_app;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP FUNCTION IF EXISTS auth_bootstrap_tenant(UUID, VARCHAR, VARCHAR, VARCHAR, CHAR, UUID, VARCHAR, VARCHAR, TEXT, UUID, UUID, UUID);
DROP FUNCTION IF EXISTS auth_lookup_user(VARCHAR, VARCHAR);
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS user_preferences;
-- +goose StatementEnd
