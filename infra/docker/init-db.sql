-- Initialize non-superuser application role for PostgreSQL RLS enforcement.
-- This role MUST NEVER have SUPERUSER or BYPASSRLS privileges.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stockvera_app') THEN
        CREATE ROLE stockvera_app LOGIN PASSWORD 'stockvera_app_dev_pw'
            NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT;
    END IF;
END
$$;

GRANT CONNECT ON DATABASE stockvera_dev TO stockvera_app;
GRANT USAGE ON SCHEMA public TO stockvera_app;

-- Ensure future tables created by stockvera_admin can be queried/mutated by stockvera_app (subject to RLS)
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stockvera_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO stockvera_app;
