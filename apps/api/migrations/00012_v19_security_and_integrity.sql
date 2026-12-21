-- +goose Up
-- +goose StatementBegin

-- 1. Demo workspace flag (isolates passwordless demo sessions, seeding, and QRIS simulation)
ALTER TABLE tenants
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE tenants SET is_demo = TRUE WHERE LOWER(code) = 'demo-mart';

-- 2. Composite UNIQUE (tenant_id, id) keys required for tenant-scoped foreign keys (F2-08)
ALTER TABLE locations    ADD CONSTRAINT locations_tenant_id_uk    UNIQUE (tenant_id, id);
ALTER TABLE users        ADD CONSTRAINT users_tenant_id_uk        UNIQUE (tenant_id, id);
ALTER TABLE products     ADD CONSTRAINT products_tenant_id_uk     UNIQUE (tenant_id, id);
ALTER TABLE product_uoms ADD CONSTRAINT product_uoms_tenant_id_uk UNIQUE (tenant_id, id);
ALTER TABLE tax_profiles ADD CONSTRAINT tax_profiles_tenant_id_uk UNIQUE (tenant_id, id);
ALTER TABLE registers    ADD CONSTRAINT registers_tenant_id_uk    UNIQUE (tenant_id, id);
ALTER TABLE pos_shifts   ADD CONSTRAINT pos_shifts_tenant_id_uk   UNIQUE (tenant_id, id);

-- 3. Replace single-column FKs with composite (tenant_id, fk_id) FKs so cross-tenant references fail at DB layer
ALTER TABLE registers
    DROP CONSTRAINT IF EXISTS registers_location_id_fkey,
    ADD CONSTRAINT registers_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE pos_shifts
    DROP CONSTRAINT IF EXISTS pos_shifts_location_id_fkey,
    DROP CONSTRAINT IF EXISTS pos_shifts_register_id_fkey,
    DROP CONSTRAINT IF EXISTS pos_shifts_cashier_id_fkey,
    ADD CONSTRAINT pos_shifts_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT pos_shifts_tenant_register_fk
        FOREIGN KEY (tenant_id, register_id) REFERENCES registers (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT pos_shifts_tenant_cashier_fk
        FOREIGN KEY (tenant_id, cashier_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE qris_intents
    DROP CONSTRAINT IF EXISTS qris_intents_location_id_fkey,
    ADD CONSTRAINT qris_intents_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE stock_balances
    DROP CONSTRAINT IF EXISTS stock_balances_location_id_fkey,
    DROP CONSTRAINT IF EXISTS stock_balances_product_id_fkey,
    ADD CONSTRAINT stock_balances_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT stock_balances_tenant_product_fk
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE stock_ledger
    DROP CONSTRAINT IF EXISTS stock_ledger_location_id_fkey,
    DROP CONSTRAINT IF EXISTS stock_ledger_product_id_fkey,
    ADD CONSTRAINT stock_ledger_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT stock_ledger_tenant_product_fk
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE sales_orders
    DROP CONSTRAINT IF EXISTS sales_orders_location_id_fkey,
    DROP CONSTRAINT IF EXISTS sales_orders_register_id_fkey,
    DROP CONSTRAINT IF EXISTS sales_orders_shift_id_fkey,
    DROP CONSTRAINT IF EXISTS sales_orders_cashier_id_fkey,
    ADD CONSTRAINT sales_orders_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT sales_orders_tenant_register_fk
        FOREIGN KEY (tenant_id, register_id) REFERENCES registers (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT sales_orders_tenant_shift_fk
        FOREIGN KEY (tenant_id, shift_id) REFERENCES pos_shifts (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT sales_orders_tenant_cashier_fk
        FOREIGN KEY (tenant_id, cashier_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE;

ALTER TABLE sales_order_items
    DROP CONSTRAINT IF EXISTS sales_order_items_product_id_fkey,
    DROP CONSTRAINT IF EXISTS sales_order_items_product_uom_id_fkey,
    ADD CONSTRAINT sales_order_items_tenant_product_fk
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT sales_order_items_tenant_uom_fk
        FOREIGN KEY (tenant_id, product_uom_id) REFERENCES product_uoms (tenant_id, id) ON DELETE CASCADE;

-- 4. User Location Assignments (F2-05 least-privilege cashier store binding)
CREATE TABLE IF NOT EXISTS user_location_assignments (
    tenant_id   UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id     UUID NOT NULL,
    location_id UUID NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (tenant_id, user_id, location_id),
    CONSTRAINT ula_tenant_user_fk
        FOREIGN KEY (tenant_id, user_id) REFERENCES users (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT ula_tenant_location_fk
        FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE user_location_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_location_assignments FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_user_location_assignments ON user_location_assignments
    USING (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
    WITH CHECK (tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, DELETE ON user_location_assignments TO stockvera_app;

-- 5. Narrow SECURITY DEFINER lookup for passwordless demo sessions (SEC-01)
CREATE OR REPLACE FUNCTION auth_lookup_demo_user(
    p_role_code VARCHAR
) RETURNS TABLE (
    user_id   UUID,
    tenant_id UUID,
    role_code VARCHAR
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT u.id, t.id, u.role_code
    FROM users u
    JOIN tenants t ON t.id = u.tenant_id
    WHERE t.is_demo = TRUE
      AND t.status = 'ACTIVE'
      AND u.is_active = TRUE
      AND UPPER(u.role_code) = UPPER(p_role_code)
    ORDER BY u.created_at ASC
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION auth_lookup_demo_user(VARCHAR) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION auth_lookup_demo_user(VARCHAR) TO stockvera_app;

-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin

REVOKE EXECUTE ON FUNCTION auth_lookup_demo_user(VARCHAR) FROM stockvera_app;
DROP FUNCTION IF EXISTS auth_lookup_demo_user(VARCHAR);

DROP POLICY IF EXISTS tenant_isolation_user_location_assignments ON user_location_assignments;
DROP TABLE IF EXISTS user_location_assignments;

ALTER TABLE sales_order_items
    DROP CONSTRAINT IF EXISTS sales_order_items_tenant_product_fk,
    DROP CONSTRAINT IF EXISTS sales_order_items_tenant_uom_fk,
    ADD CONSTRAINT sales_order_items_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id),
    ADD CONSTRAINT sales_order_items_product_uom_id_fkey FOREIGN KEY (product_uom_id) REFERENCES product_uoms(id);

ALTER TABLE sales_orders
    DROP CONSTRAINT IF EXISTS sales_orders_tenant_location_fk,
    DROP CONSTRAINT IF EXISTS sales_orders_tenant_register_fk,
    DROP CONSTRAINT IF EXISTS sales_orders_tenant_shift_fk,
    DROP CONSTRAINT IF EXISTS sales_orders_tenant_cashier_fk,
    ADD CONSTRAINT sales_orders_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id),
    ADD CONSTRAINT sales_orders_register_id_fkey FOREIGN KEY (register_id) REFERENCES registers(id),
    ADD CONSTRAINT sales_orders_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES pos_shifts(id),
    ADD CONSTRAINT sales_orders_cashier_id_fkey FOREIGN KEY (cashier_id) REFERENCES users(id);

ALTER TABLE stock_ledger
    DROP CONSTRAINT IF EXISTS stock_ledger_tenant_location_fk,
    DROP CONSTRAINT IF EXISTS stock_ledger_tenant_product_fk,
    ADD CONSTRAINT stock_ledger_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
    ADD CONSTRAINT stock_ledger_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;

ALTER TABLE stock_balances
    DROP CONSTRAINT IF EXISTS stock_balances_tenant_location_fk,
    DROP CONSTRAINT IF EXISTS stock_balances_tenant_product_fk,
    ADD CONSTRAINT stock_balances_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE,
    ADD CONSTRAINT stock_balances_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;

ALTER TABLE qris_intents
    DROP CONSTRAINT IF EXISTS qris_intents_tenant_location_fk,
    ADD CONSTRAINT qris_intents_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id);

ALTER TABLE pos_shifts
    DROP CONSTRAINT IF EXISTS pos_shifts_tenant_location_fk,
    DROP CONSTRAINT IF EXISTS pos_shifts_tenant_register_fk,
    DROP CONSTRAINT IF EXISTS pos_shifts_tenant_cashier_fk,
    ADD CONSTRAINT pos_shifts_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id),
    ADD CONSTRAINT pos_shifts_register_id_fkey FOREIGN KEY (register_id) REFERENCES registers(id),
    ADD CONSTRAINT pos_shifts_cashier_id_fkey FOREIGN KEY (cashier_id) REFERENCES users(id);

ALTER TABLE registers
    DROP CONSTRAINT IF EXISTS registers_tenant_location_fk,
    ADD CONSTRAINT registers_location_id_fkey FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE;

ALTER TABLE pos_shifts   DROP CONSTRAINT IF EXISTS pos_shifts_tenant_id_uk;
ALTER TABLE registers    DROP CONSTRAINT IF EXISTS registers_tenant_id_uk;
ALTER TABLE tax_profiles DROP CONSTRAINT IF EXISTS tax_profiles_tenant_id_uk;
ALTER TABLE product_uoms DROP CONSTRAINT IF EXISTS product_uoms_tenant_id_uk;
ALTER TABLE products     DROP CONSTRAINT IF EXISTS products_tenant_id_uk;
ALTER TABLE users        DROP CONSTRAINT IF EXISTS users_tenant_id_uk;
ALTER TABLE locations    DROP CONSTRAINT IF EXISTS locations_tenant_id_uk;

ALTER TABLE tenants DROP COLUMN IF EXISTS is_demo;

-- +goose StatementEnd
