#!/usr/bin/env node
/**
 * Prompt-caching benchmark for POST /v1/analyze/tenant-usage.
 *
 * Fires the endpoint 4 times for the same tenant:
 *   call 1: cold cache (first call writes the cache)
 *   calls 2-4: should hit the cache
 *
 * Logs cache_read_input_tokens vs input_tokens and the wall-clock time,
 * computes cost reduction and TTFT speedup.
 *
 * Requires ANTHROPIC_API_KEY set on the server.
 */
import { setTimeout as sleep } from 'node:timers/promises';

const KEY =
  process.env.ACME_KEY || 'mbe_live__967Ulzyp_aioiwhV3v8jJG_D3-llfx3';
const URL = process.env.URL || 'http://localhost:3000';

async function fireOne(label) {
  const t0 = performance.now();
  const res = await fetch(`${URL}/v1/analyze/tenant-usage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY },
    body: JSON.stringify({ windowDays: 7 }),
  });
  const body = await res.json();
  const ms = performance.now() - t0;

  if (!res.ok) {
    console.log(`[${label}] HTTP ${res.status} → ${body?.error?.message ?? 'error'}`);
    return null;
  }

  return { label, ms, body };
}

async function fetchMetrics() {
  const r = await fetch(`${URL}/metrics`);
  const t = await r.text();
  const buckets = {};
  for (const line of t.split('\n')) {
    const m = line.match(/^mbe_claude_input_tokens_sum\{state="(\w+)"/);
    if (m) {
      const sum = Number(line.split(' ').pop());
      buckets[m[1]] = sum;
    }
  }
  return buckets;
}

console.log(`Target: ${URL}`);
const before = await fetchMetrics();
console.log(`Starting totals from /metrics:`, before);

const results = [];
for (let i = 1; i <= 4; i++) {
  const label = i === 1 ? 'cold' : `warm#${i - 1}`;
  const r = await fireOne(label);
  if (r) results.push(r);
  await sleep(500);
}

const after = await fetchMetrics();
console.log('\nEnding totals from /metrics:', after);

console.log('\n=== wall-clock times ===');
for (const r of results) {
  console.log(`  ${r.label.padEnd(8)} ${r.ms.toFixed(0)} ms`);
}

if (results.length >= 2) {
  const cold = results[0].ms;
  const warm = results.slice(1).reduce((a, r) => a + r.ms, 0) / (results.length - 1);
  console.log(`\n  cold:      ${cold.toFixed(0)} ms`);
  console.log(`  warm avg:  ${warm.toFixed(0)} ms`);
  console.log(`  speedup:   ${(cold / warm).toFixed(2)}×`);
}

const read = (after.cache_read ?? 0) - (before.cache_read ?? 0);
const write = (after.cache_write ?? 0) - (before.cache_write ?? 0);
const uncached = (after.uncached ?? 0) - (before.uncached ?? 0);

console.log(`\n=== Claude token accounting across the ${results.length} calls ===`);
console.log(`  cache_read_input_tokens total:     ${read}`);
console.log(`  cache_write_input_tokens total:    ${write}`);
console.log(`  uncached input_tokens total:       ${uncached}`);

const inputSum = read + write + uncached;
if (inputSum > 0) {
  const cachedPct = ((read / inputSum) * 100).toFixed(1);
  // Pricing for Opus 4.7: $5 / 1M input, cache reads ~0.1x, cache writes ~1.25x (5 min TTL)
  // Actual cost = read * 0.5/1M + write * 6.25/1M + uncached * 5/1M, per million
  const actual = (read * 0.5 + write * 6.25 + uncached * 5) / 1_000_000;
  const naive = (inputSum * 5) / 1_000_000;
  console.log(`  cached share:                       ${cachedPct}%`);
  console.log(`  actual input cost (Opus 4.7):      $${actual.toFixed(4)}`);
  console.log(`  naive (no cache) cost:             $${naive.toFixed(4)}`);
  console.log(`  savings:                            ${((1 - actual / naive) * 100).toFixed(1)}%`);
}
