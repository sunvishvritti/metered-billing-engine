#!/usr/bin/env bash
# RLS boundary test — proves tenant isolation works end to end.
#
# Runs as two users:
#   1. mbe      (superuser) — seeds data, bypassing RLS
#   2. mbe_app  (app role)  — the one subject to RLS
set -e

CONTAINER=mbe-postgres
DB=mbe

ACME_ID='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
GLOBEX_ID='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'

AS_ADMIN="docker exec -i $CONTAINER psql -U mbe -d $DB -v ON_ERROR_STOP=1"
AS_APP="docker exec -i -e PGPASSWORD=mbe_app_dev_password $CONTAINER \
          psql -U mbe_app -d $DB -h 127.0.0.1 -v ON_ERROR_STOP=0"

echo "============================================================"
echo "SEED (as superuser mbe — bypasses RLS)"
echo "============================================================"
$AS_ADMIN <<SQL
TRUNCATE usage_events, api_keys, tenants RESTART IDENTITY CASCADE;
INSERT INTO tenants (id, name, slug) VALUES
  ('$ACME_ID',   'Acme',   'acme'),
  ('$GLOBEX_ID', 'Globex', 'globex');
INSERT INTO usage_events (tenant_id, endpoint) VALUES
  ('$ACME_ID',   '/api/acme-1'),
  ('$ACME_ID',   '/api/acme-2'),
  ('$GLOBEX_ID', '/api/globex-1');
SELECT tenant_id, endpoint FROM usage_events ORDER BY endpoint;
SQL

echo
echo "============================================================"
echo "TEST 1: No context set → expect 0 rows (RLS default-denies)"
echo "============================================================"
$AS_APP <<SQL
SELECT endpoint FROM usage_events;
SQL

echo
echo "============================================================"
echo "TEST 2: context = Acme → expect 2 Acme rows only"
echo "============================================================"
$AS_APP <<SQL
BEGIN;
SET LOCAL app.current_tenant = '$ACME_ID';
SELECT endpoint FROM usage_events;
COMMIT;
SQL

echo
echo "============================================================"
echo "TEST 3: context = Globex → expect 1 Globex row only"
echo "============================================================"
$AS_APP <<SQL
BEGIN;
SET LOCAL app.current_tenant = '$GLOBEX_ID';
SELECT endpoint FROM usage_events;
COMMIT;
SQL

echo
echo "============================================================"
echo "TEST 4: context = Acme, INSERT with Globex tenant_id → expect FAIL"
echo "============================================================"
$AS_APP <<SQL
BEGIN;
SET LOCAL app.current_tenant = '$ACME_ID';
INSERT INTO usage_events (tenant_id, endpoint) VALUES ('$GLOBEX_ID', '/api/evil');
COMMIT;
SQL

echo
echo "============================================================"
echo "TEST 5: context = Acme, INSERT with Acme tenant_id → expect OK"
echo "============================================================"
$AS_APP <<SQL
BEGIN;
SET LOCAL app.current_tenant = '$ACME_ID';
INSERT INTO usage_events (tenant_id, endpoint) VALUES ('$ACME_ID', '/api/acme-3');
SELECT endpoint FROM usage_events;
COMMIT;
SQL

echo
echo "============================================================"
echo "DONE"
echo "============================================================"
