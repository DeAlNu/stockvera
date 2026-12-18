-- +goose Up
-- +goose StatementBegin

-- Narrow SECURITY DEFINER helpers so stockvera_app can rotate and revoke opaque refresh
-- cookies without relaxing RLS isolation on refresh_tokens.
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

CREATE OR REPLACE FUNCTION auth_revoke_refresh_token(
    p_token_hash CHAR(64)
) RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE refresh_tokens
    SET revoked_at = NOW()
    WHERE token_hash = p_token_hash
      AND revoked_at IS NULL;
$$;

REVOKE ALL ON FUNCTION auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_revoke_refresh_token(CHAR(64)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ) TO stockvera_app;
GRANT EXECUTE ON FUNCTION auth_revoke_refresh_token(CHAR(64)) TO stockvera_app;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
REVOKE EXECUTE ON FUNCTION auth_revoke_refresh_token(CHAR(64)) FROM stockvera_app;
REVOKE EXECUTE ON FUNCTION auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ) FROM stockvera_app;
DROP FUNCTION IF EXISTS auth_revoke_refresh_token(CHAR(64));
DROP FUNCTION IF EXISTS auth_rotate_refresh_token(CHAR(64), UUID, CHAR(64), TIMESTAMPTZ);
-- +goose StatementEnd
