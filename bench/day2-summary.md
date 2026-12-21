# Day 2 Benchmarks — baseline synchronous ingest path

Hardware: local dev laptop (Linux, Docker Postgres 16 on same host, Node 22).
Build: `npm run build` → `node dist/main.js` with `LOG_LEVEL=warn`.
Tool: `autocannon`.
Warm-up: 30 POSTs before each run.

---

## 1. `GET /` — framework overhead (trivial handler)

Isolates: HTTP + Express + ClsModule middleware + global interceptor + global filter + pino logging.
Does **not** touch Postgres, auth, or RLS.

| Concurrency | p50 | p97.5 | p99 | Max | Avg RPS |
|---|---|---|---|---|---|
| **c=10, 10s** | **5 ms** | 13 ms | 16 ms | 29 ms | **1,675** |

This is the true "framework overhead" number — Nest + middleware + interceptor + filter adds ~5 ms to a bare HTTP response.

---

## 2. `POST /v1/events` — full ingest path (SYNCHRONOUS)

Does per request:
1. ApiKeyGuard: `SELECT tenant_id FROM api_keys WHERE key_hash = $1`
2. TenantRunner: `BEGIN` → `SELECT set_config('app.current_tenant', ..., true)` → `INSERT INTO usage_events ...` → `COMMIT`

Total: **5 round trips to Postgres per request**.

| Concurrency | p50 | p97.5 | p99 | Max | Avg RPS |
|---|---|---|---|---|---|
| **c=10, 15s** | **24 ms** | 41 ms | 46 ms | 111 ms | **392** |
| **c=50, 15s** | 106 ms | 164 ms | 184 ms | 298 ms | **450** (ceiling) |

Latency climbs with concurrency because node + Postgres saturate — ~450 RPS is the effective ceiling for the synchronous path on this setup.

---

## Interpretation

The ingest ceiling of ~450 RPS is limited by the 5-query synchronous round trip to Postgres.

**Day 4 unlocks the 5K+ RPS claim** by moving the ingest write off the synchronous path:

- API accepts the event → publishes to RabbitMQ → returns 202 (fire-and-forget)
- Worker consumes RabbitMQ in batches of 100 → single bulk INSERT to Postgres
- RabbitMQ publish is ~1 ms; DB write is amortized over 100 events, so ~0.1 ms per event

That is the architectural reason the project is designed this way — not performance mystery, but a design choice we haven't shipped yet.

---

## Honest resume numbers (as of end of Day 2)

- **Framework overhead:** p50 5 ms, p99 16 ms (GET /, c=10).
- **Synchronous ingest baseline:** p50 24 ms, p99 46 ms, ~450 RPS ceiling.
- **Async ingest claim (Day 4):** to be remeasured after RabbitMQ is wired.
