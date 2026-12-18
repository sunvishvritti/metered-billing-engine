-- ============================================================
-- Migration 001: initial schema
-- Creates: tenants, api_keys, usage_events
-- Adds:    foreign keys, indexes, RLS + tenant-isolation policy
-- ============================================================

-- gen_random_uuid() lives in this extension
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- tenants
-- ------------------------------------------------------------
CREATE TABLE tenants (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL,
  slug       TEXT        NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------
-- api_keys
-- ------------------------------------------------------------
CREATE TABLE api_keys (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  key_hash   TEXT        NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ NULL
);

CREATE INDEX idx_api_keys_tenant_id ON api_keys (tenant_id);

-- ------------------------------------------------------------
-- usage_events
-- ------------------------------------------------------------
CREATE TABLE usage_events (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID        NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  endpoint   TEXT        NOT NULL,
  metadata   JSONB       NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_usage_events_tenant_created ON usage_events (tenant_id, created_at);

-- ============================================================
-- Row-Level Security (RLS)
-- The resume claim: "Postgres row-level security over schema-per-tenant"
-- ============================================================

-- Turn RLS on for the tables that hold tenant-scoped data.
-- The tenants table itself does NOT need RLS — it's looked up by the API
-- gateway before any tenant context exists.
ALTER TABLE api_keys     ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_events ENABLE ROW LEVEL SECURITY;

-- The policy: a row is visible only if its tenant_id matches
-- the current_setting('app.current_tenant') value.
-- Our app sets this per request via `SET LOCAL app.current_tenant = '<uuid>'`.
CREATE POLICY tenant_isolation ON api_keys
  USING (tenant_id = current_setting('app.current_tenant', true)::uuid);

CREATE POLICY tenant_isolation ON usage_events
  USING (tenant_id = current_setting('app.current_tenant', true)::uuid);
