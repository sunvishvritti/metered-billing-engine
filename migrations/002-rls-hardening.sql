-- ============================================================
-- Migration 002: RLS hardening
-- - Adds WITH CHECK (so writes are isolated, not just reads)
-- - Creates a non-superuser app role (so RLS actually applies)
-- - FORCEs RLS even for table owners
-- ============================================================

-- 1. Patch policies to cover writes (WITH CHECK)
--    Drop + recreate because Postgres has no ALTER POLICY ... ADD WITH CHECK.
DROP POLICY IF EXISTS tenant_isolation ON api_keys;
DROP POLICY IF EXISTS tenant_isolation ON usage_events;

CREATE POLICY tenant_isolation ON api_keys
  USING      (tenant_id = current_setting('app.current_tenant', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

CREATE POLICY tenant_isolation ON usage_events
  USING      (tenant_id = current_setting('app.current_tenant', true)::uuid)
  WITH CHECK (tenant_id = current_setting('app.current_tenant', true)::uuid);

-- 2. Create the low-privilege app role.
--    The Docker image creates `mbe` as a superuser — superusers bypass RLS.
--    The app will connect as mbe_app, which does NOT bypass RLS.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mbe_app') THEN
    CREATE ROLE mbe_app WITH LOGIN PASSWORD 'mbe_app_dev_password' NOBYPASSRLS;
  END IF;
END $$;

GRANT CONNECT ON DATABASE mbe                                TO mbe_app;
GRANT USAGE   ON SCHEMA   public                             TO mbe_app;
GRANT SELECT, INSERT, UPDATE, DELETE
      ON tenants, api_keys, usage_events                     TO mbe_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public                TO mbe_app;

-- 3. FORCE RLS: apply policies even if mbe_app ever becomes the table owner.
--    Belt + suspenders.
ALTER TABLE api_keys     FORCE ROW LEVEL SECURITY;
ALTER TABLE usage_events FORCE ROW LEVEL SECURITY;
