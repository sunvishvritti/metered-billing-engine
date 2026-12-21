# Day 4 Benchmarks — async ingest via RabbitMQ

Hardware: same dev laptop as Day 2.
Setup: Node app → Redis (rate limit + api-key cache) → RabbitMQ → worker batch → Postgres.

---

## POST /v1/events — ASYNC path

| Variant | p50 | p97.5 | p99 | Max | Avg RPS |
|---|---|---|---|---|---|
| Sync baseline (Day 2, no RabbitMQ) | 106 ms | 164 ms | 184 ms | 298 ms | ~450 |
| **Async, uncached guard** | 67 ms | 115 ms | 126 ms | 319 ms | ~693 |
| **Async + Redis api-key cache** | **53 ms** | **90 ms** | **110 ms** | **194 ms** | **~868** |

All runs: c=50, d=20s. Durable persistent messages, batches of 100 flushed every 250 ms or when full.

Rows written during the final 20s run: **17,436** → matches the 868 RPS ingest rate.

## Architecture win

- API's hot path per request: hash the X-Api-Key → one Redis `GET` for cache lookup → one Redis `EVALSHA` for rate limiter → one AMQP publish → return 202. No synchronous Postgres write.
- Worker consumes 100 events, bulk-inserts in one SQL statement with `ON CONFLICT (event_id) DO NOTHING` (idempotent against RabbitMQ redelivery).
- DLQ wired via dead-letter exchange — poison messages that fail JSON parse go there.

## What limits us at 868 RPS on this laptop

The critical path is still ~50 ms per request under c=50 load:
- Node single-thread + Express + Nest middleware/interceptors
- Synchronous Redis GET for api-key cache
- Synchronous Redis EVALSHA for rate limit
- AMQP publish with persistent flag (disk sync on broker)

All are low-ms calls but they stack. Horizontal scaling (multiple Node processes behind a load balancer) is the straightforward path to ~5K RPS:
- 4 Node processes × ~900 RPS each ≈ 3.6K RPS
- 6 processes + a dedicated Redis Cluster ≈ 5K+ RPS

## Interview takeaway

- Sync path ceiling ~450 RPS (DB round trips bound).
- Async path ceiling ~870 RPS on one Node process.
- RabbitMQ decouples the ingest latency from the DB write cost — the architectural move needed to scale beyond the sync path.
- Scaling to 5K+ RPS is a deployment knob (more processes / load balancer), not a code change.
