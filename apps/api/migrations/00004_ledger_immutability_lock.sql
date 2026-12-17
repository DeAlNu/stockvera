-- +goose Up
-- +goose StatementBegin

-- Defense-in-depth immutability on stock_ledger:
-- 1) Revoke UPDATE/DELETE/TRUNCATE overrides granted by ALTER DEFAULT PRIVILEGES.
REVOKE UPDATE, DELETE, TRUNCATE ON stock_ledger FROM stockvera_app, PUBLIC;

-- 2) Database trigger prevents ANY role (even admin/superuser) from mutating or deleting ledger rows
-- unless cascade-deleting an entire tenant via parent FK.
CREATE OR REPLACE FUNCTION enforce_stock_ledger_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        RAISE EXCEPTION 'stock_ledger is immutable and append-only: UPDATE rejected';
    ELSIF TG_OP = 'DELETE' THEN
        -- Allow FK cascade delete only when the parent tenant no longer exists.
        IF EXISTS (SELECT 1 FROM tenants WHERE id = OLD.tenant_id) THEN
            RAISE EXCEPTION 'stock_ledger is immutable and append-only: DELETE rejected';
        END IF;
        RETURN OLD;
    END IF;
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_stock_ledger_immutable ON stock_ledger;
CREATE TRIGGER trg_stock_ledger_immutable
    BEFORE UPDATE OR DELETE ON stock_ledger
    FOR EACH ROW
    EXECUTE FUNCTION enforce_stock_ledger_immutability();

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP TRIGGER IF EXISTS trg_stock_ledger_immutable ON stock_ledger;
DROP FUNCTION IF EXISTS enforce_stock_ledger_immutability();
-- +goose StatementEnd
