-- ============================================================
-- Migration 003: api_keys is a bootstrap-lookup table, not tenant data.
--
-- The API-key → tenant lookup must happen BEFORE any tenant context exists,
-- so RLS on api_keys creates a chicken-and-egg problem. We drop RLS here.
-- Real tenant data (usage_events, etc.) keeps RLS.
--
-- Security note: in production, key_hash stores a bcrypt/argon2 hash of the
-- client's key — not the plain text. An attacker who can list api_keys gets
-- hashes, not usable keys.
-- ============================================================

DROP POLICY IF EXISTS tenant_isolation ON api_keys;
ALTER TABLE api_keys NO FORCE ROW LEVEL SECURITY;
ALTER TABLE api_keys DISABLE ROW LEVEL SECURITY;
