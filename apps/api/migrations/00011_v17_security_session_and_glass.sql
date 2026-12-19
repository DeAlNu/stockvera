-- +goose Up
-- +goose StatementBegin

-- 1. Expand glass_intensity CHECK constraint dynamically for 12 curated presets + custom.
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    SELECT c.conname INTO v_conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'user_preferences'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%glass_intensity%';

    IF v_conname IS NOT NULL THEN
        EXECUTE format('ALTER TABLE user_preferences DROP CONSTRAINT %I', v_conname);
    END IF;
END $$;

ALTER TABLE user_preferences
    ADD CONSTRAINT user_preferences_glass_intensity_check
    CHECK (glass_intensity IN (
        'crystal_clear', 'frosted_mist', 'arctic_ice', 'balanced',
        'milky_porcelain', 'velvet_satin', 'smoked_quartz', 'liquid_prism',
        'deep', 'subtle', 'matte_paper', 'solid_eco', 'high_contrast', 'custom'
    ));

-- 2. Add compact navigation mode, custom glass JSON, and per-user session/idle controls.
ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS compact_nav_mode VARCHAR(24) NOT NULL DEFAULT 'navbar_transform'
        CHECK (compact_nav_mode IN ('navbar_transform', 'burger'));

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS glass_custom_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS session_mode VARCHAR(24) NOT NULL DEFAULT 'device_remember'
        CHECK (session_mode IN ('device_remember', 'tab_session', 'strict_duration'));

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS session_max_minutes INT NOT NULL DEFAULT 480
        CHECK (session_max_minutes BETWEEN 15 AND 43200);

ALTER TABLE user_preferences
    ADD COLUMN IF NOT EXISTS idle_timeout_minutes INT NOT NULL DEFAULT 0
        CHECK (idle_timeout_minutes BETWEEN 0 AND 1440);

-- 3. Add revoke-all-user-tokens helper for token-reuse defense and sign-out-everywhere.
CREATE OR REPLACE FUNCTION auth_revoke_all_user_tokens(
    p_user_id UUID
) RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE refresh_tokens
    SET revoked_at = NOW()
    WHERE user_id = p_user_id
      AND revoked_at IS NULL;
$$;

-- 4. Upgrade refresh token rotation with token-reuse detection.
CREATE OR REPLACE FUNCTION auth_rotate_refresh_token(
    p_old_hash CHAR(64),
    p_new_id UUID,
    p_new_hash CHAR(64),
    p_new_expires TIMESTAMPTZ
) RETURNS TABLE (
    tenant_id UUID,
    user_id   UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant_id UUID;
    v_user_id   UUID;
    v_revoked   TIMESTAMPTZ;
BEGIN
    UPDATE refresh_tokens rt
    SET revoked_at = NOW()
    WHERE rt.token_hash = p_old_hash
      AND rt.revoked_at IS NULL
      AND rt.expires_at > NOW()
    RETURNING rt.tenant_id, rt.user_id INTO v_tenant_id, v_user_id;

    IF v_tenant_id IS NOT NULL THEN
        INSERT INTO refresh_tokens (id, tenant_id, user_id, token_hash, expires_at)
        VALUES (p_new_id, v_tenant_id, v_user_id, p_new_hash, p_new_expires);

        tenant_id := v_tenant_id;
        user_id := v_user_id;
        RETURN NEXT;
        RETURN;
    END IF;

    -- Reuse detection: if an already-revoked token (>10s old) is replayed, revoke all user sessions.
    SELECT rt.user_id, rt.revoked_at INTO v_user_id, v_revoked
    FROM refresh_tokens rt
    WHERE rt.token_hash = p_old_hash
    LIMIT 1;

    IF v_user_id IS NOT NULL AND v_revoked IS NOT NULL AND v_revoked < NOW() - INTERVAL '10 seconds' THEN
        UPDATE refresh_tokens
        SET revoked_at = NOW()
        WHERE user_id = v_user_id
          AND revoked_at IS NULL;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION auth_revoke_all_user_tokens(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_revoke_all_user_tokens(UUID) TO stockvera_app;
REVOKE ALL ON FUNCTION auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ) TO stockvera_app;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
REVOKE EXECUTE ON FUNCTION auth_revoke_all_user_tokens(UUID) FROM stockvera_app;
DROP FUNCTION IF EXISTS auth_revoke_all_user_tokens(UUID);

ALTER TABLE user_preferences DROP COLUMN IF EXISTS idle_timeout_minutes;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS session_max_minutes;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS session_mode;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS glass_custom_config;
ALTER TABLE user_preferences DROP COLUMN IF EXISTS compact_nav_mode;

UPDATE user_preferences
SET glass_intensity = 'balanced'
WHERE glass_intensity NOT IN ('subtle', 'balanced', 'deep', 'solid_eco');

ALTER TABLE user_preferences DROP CONSTRAINT IF EXISTS user_preferences_glass_intensity_check;
ALTER TABLE user_preferences
    ADD CONSTRAINT user_preferences_glass_intensity_check
    CHECK (glass_intensity IN ('subtle', 'balanced', 'deep', 'solid_eco'));

CREATE OR REPLACE FUNCTION auth_rotate_refresh_token(
    p_old_hash CHAR(64),
    p_new_id UUID,
    p_new_hash CHAR(64),
    p_new_expires TIMESTAMPTZ
) RETURNS TABLE (
    tenant_id UUID,
    user_id   UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant_id UUID;
    v_user_id   UUID;
BEGIN
    UPDATE refresh_tokens rt
    SET revoked_at = NOW()
    WHERE rt.token_hash = p_old_hash
      AND rt.revoked_at IS NULL
      AND rt.expires_at > NOW()
    RETURNING rt.tenant_id, rt.user_id INTO v_tenant_id, v_user_id;

    IF v_tenant_id IS NULL THEN
        RETURN;
    END IF;

    INSERT INTO refresh_tokens (id, tenant_id, user_id, token_hash, expires_at)
    VALUES (p_new_id, v_tenant_id, v_user_id, p_new_hash, p_new_expires);

    tenant_id := v_tenant_id;
    user_id := v_user_id;
    RETURN NEXT;
END;
$$;
-- +goose StatementEnd
