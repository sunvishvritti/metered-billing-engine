#!/usr/bin/env node
/**
 * Seed real, hashed API keys for the two demo tenants.
 * Prints the plaintext keys ONCE — these never exist in the DB.
 */
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

const { Client } = pg;

const TENANTS = [
  { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Acme' },
  { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Globex' },
];

function generateKey() {
  // Stripe/GitHub style: short prefix + high-entropy body
  return `mbe_live_${randomBytes(24).toString('base64url')}`;
}

function hashApiKey(key) {
  return createHash('sha256').update(key).digest('hex');
}

const client = new Client({
  host: 'localhost',
  port: 5432,
  user: 'mbe',
  password: 'mbe_dev_password',
  database: 'mbe',
});

await client.connect();

// Wipe existing demo keys and insert fresh ones
await client.query(
  `DELETE FROM api_keys WHERE tenant_id = ANY($1)`,
  [TENANTS.map((t) => t.id)],
);

console.log('\n============================================================');
console.log('  Fresh API keys — save these, they will never be shown again');
console.log('============================================================');

for (const t of TENANTS) {
  const key = generateKey();
  const hash = hashApiKey(key);
  await client.query(
    `INSERT INTO api_keys (tenant_id, key_hash) VALUES ($1, $2)`,
    [t.id, hash],
  );
  console.log(`  ${t.name.padEnd(8)} ${key}`);
}

console.log('============================================================\n');

await client.end();
