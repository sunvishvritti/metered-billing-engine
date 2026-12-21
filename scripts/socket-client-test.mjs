#!/usr/bin/env node
/**
 * End-to-end Socket.io test.
 * 1. Connect as Acme.
 * 2. Fire 3 events over HTTP from Acme → should receive all 3 via WS.
 * 3. Fire 1 event from Globex → Acme should NOT receive it (tenant isolation).
 */
import { io } from 'socket.io-client';
import { setTimeout as sleep } from 'node:timers/promises';

const ACME = process.env.ACME_KEY || 'mbe_live__967Ulzyp_aioiwhV3v8jJG_D3-llfx3';
const GLOBEX =
  process.env.GLOBEX_KEY || 'mbe_live_c5hVxUrCQDGlHsIMM91Op_O9VfARMZrv';
const URL = process.env.URL || 'http://localhost:3000';

console.log(`[connect]  as Acme → ${URL}`);
const socket = io(URL, {
  transports: ['websocket'],
  auth: { apiKey: ACME },
});

socket.on('connect', () => console.log(`[connect]  ok · sid=${socket.id}`));
socket.on('connected', (p) =>
  console.log(`[connect]  tenant: ${p.tenantId}`),
);
socket.on('error', (e) => console.error('[error]   ', e));

const received = [];
socket.on('usage.event', (payload) => {
  received.push(payload);
  console.log(
    `[recv]     ${payload.endpoint.padEnd(16)} id=${payload.eventId.slice(0, 8)}`,
  );
});

await new Promise((res) => socket.once('connected', res));
await sleep(200);

async function fire(key, endpoint) {
  const r = await fetch(`${URL}/v1/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': key },
    body: JSON.stringify({ endpoint, metadata: { cost: 1 } }),
  });
  const body = await r.json();
  console.log(
    `[fire]     ${endpoint.padEnd(16)} → ${r.status} id=${body?.data?.eventId?.slice(0, 8) ?? '?'}`,
  );
}

console.log('\n[test]     firing 3 events from Acme');
await fire(ACME, '/api/live-1');
await fire(ACME, '/api/live-2');
await fire(ACME, '/api/live-3');

console.log('\n[test]     firing 1 event from Globex (should NOT show up)');
await fire(GLOBEX, '/api/globex-live');

await sleep(800);

console.log(`\n[result]   Acme received ${received.length} events (expected 3)`);
if (received.length === 3 && received.every((e) => e.endpoint.startsWith('/api/live'))) {
  console.log('[result]   PASS — tenant isolation + live fanout working');
  process.exit(0);
} else {
  console.log('[result]   FAIL');
  process.exit(1);
}
