# Distributed Real-Time Metered Billing & Rate-Limiting Engine

A multi-tenant metered billing and rate-limiting engine built on NestJS, PostgreSQL (with row-level security), Redis (Lua-scripted sliding-window limiter), RabbitMQ (batched event consumer), and Socket.io (live analytics). Designed to ingest high-frequency usage events per tenant, enforce per-tenant quotas atomically, and stream real-time consumption metrics to a dashboard — without write-locking the database under burst load.

> **Status:** Actively shipping Dec 13–19, 2026. Each day of the build corresponds to a layer of the architecture. See [Build Log](#build-log) below for day-by-day commits.

---

## Why this project

Rate limiting, metered billing, and multi-tenant isolation are three of the most commonly-asked backend system design topics. This project builds all three as one coherent system so the trade-offs are concrete, not theoretical.

Specifically, it answers:

- How do you isolate tenant data on a single Postgres cluster without schema-per-tenant migration pain?
- How do you enforce per-tenant rate limits atomically under concurrent load without race conditions?
- How do you ingest 1K+ events/sec into Postgres without write-locks?
- How do you stream live tenant analytics to a dashboard and scale it horizontally?

---

## Architecture

```
       Client
         │
         ▼
 ┌─────────────────┐       ┌──────────────┐
 │  NestJS API     │──────▶│  Redis       │  (rate limit, cache)
 │  Gateway        │◀──────│  + Lua       │
 └────────┬────────┘       └──────────────┘
          │
          │ publish usage event
          ▼
 ┌─────────────────┐
 │   RabbitMQ      │  (exchange + queue + DLQ)
 └────────┬────────┘
          │ batch consume (100 at a time)
          ▼
 ┌─────────────────┐       ┌──────────────┐
 │  Worker         │──────▶│  PostgreSQL  │  (RLS per tenant)
 └─────────────────┘       └──────┬───────┘
                                  │
                                  ▼
                           ┌──────────────┐
                           │  Socket.io   │  (live dashboard,
                           │  gateway     │   Redis adapter for
                           └──────────────┘    multi-node fanout)
```

## Tech stack

| Layer | Choice |
|---|---|
| API framework | NestJS (TypeScript) |
| Database | PostgreSQL 16 with row-level security |
| ORM | TypeORM |
| Cache + rate limit | Redis 7 + Lua script (ZSET sliding window) |
| Message broker | RabbitMQ 3.13 (topic exchange + DLQ) |
| Realtime | Socket.io + Redis adapter |
| Containers | Docker, docker-compose |
| CI/CD | GitHub Actions |
| Observability | pino logs + Prometheus `/metrics` |

## Key design decisions

### Multi-tenancy: row-level security over schema-per-tenant
- Chose Postgres RLS on a single shared cluster
- ~10× lower connection-pool overhead vs one pool per tenant schema
- Single migration path — no per-tenant schema drift
- Trade-off accepted: noisy-neighbor risk on hot tables, mitigated by tenant-scoped indexes + row-count-based partitioning (later)

### Rate limiting: Lua over application-code
- Lua script runs atomically inside Redis — no TOCTOU race across API nodes
- Sliding-window via ZSET: `ZADD` + `ZREMRANGEBYSCORE` + `ZCARD` in one atomic block
- Chosen over fixed-window (burst leakage at boundaries) and token bucket (more state to manage)

### Event ingest: RabbitMQ batch over direct DB write
- API publishes to RabbitMQ in-memory; returns 202 immediately
- Worker consumes in batches of 100, bulk-inserts into Postgres
- Eliminates DB write-lock contention under burst load
- Idempotency via unique `event_id` index; poison messages → DLQ

### Live analytics: Socket.io + Redis adapter
- Multi-node API horizontally scaled; Socket.io Redis adapter fans out across nodes
- Per-tenant rooms keep bandwidth scoped

---

## Local setup

```bash
git clone https://github.com/sunvishvritti/metered-billing-engine.git
cd metered-billing-engine
docker compose up -d           # Postgres + Redis + RabbitMQ
npm install
npm run migration:run
npm run start:dev
```

Hit the ingest endpoint:
```bash
curl -X POST http://localhost:3000/v1/events \
  -H "X-Api-Key: <tenant_key>" \
  -H "Content-Type: application/json" \
  -d '{"endpoint": "/api/search", "metadata": {"cost": 1}}'
```

---

## Benchmarks

Benchmarks are run on a local Docker setup (8 vCPU / 16 GB RAM) with `autocannon`. Results get committed under `bench/` as the layers ship.

| Metric | Target | Actual |
|---|---|---|
| Ingest sustained RPS | 5,000 | TBD (Day 2) |
| Ingest p50 latency | < 2ms | TBD (Day 2) |
| Ingest p99 latency | < 12ms | TBD (Day 2) |
| Rate-limiter atomicity (concurrent) | 3,000 RPS | TBD (Day 3) |
| Event-to-DB write throughput | 1,000 events/sec | TBD (Day 4) |

---

## Build Log

| Day | Date | Layer | Status |
|---|---|---|---|
| 1 | Dec 13 | Multi-tenant schema + RLS boundary test | In progress |
| 2 | Dec 14 | REST ingest + auth + request lifecycle + benchmark | — |
| 3 | Dec 15 | Redis Lua sliding-window rate limiter | — |
| 4 | Dec 16 | RabbitMQ batch consumer + DLQ + idempotency | — |
| 5 | Dec 17 | Socket.io gateway + Redis adapter + multi-node scaling | — |
| 6 | Dec 18 | Docker multi-stage + CI/CD + observability | — |
| 7 | Dec 19 | README polish + Loom walkthrough + production-mode run | — |

---

## Companion project

The AI-native extension of this engine lives in a separate repo:

**[billing-engine-mcp](https://github.com/sunvishvritti/billing-engine-mcp)** — Model Context Protocol server exposing the billing engine as tools to Claude, plus an LLM-powered usage-anomaly detector.

---

## Author

B. Sunvish Bhatt · [github.com/sunvishvritti](https://github.com/sunvishvritti) · Hyderabad, India
