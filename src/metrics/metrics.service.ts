import { Injectable, Logger } from '@nestjs/common';
import {
  Counter,
  Gauge,
  Histogram,
  Registry,
  collectDefaultMetrics,
} from 'prom-client';

/**
 * Prometheus metrics registry. Exposed at GET /metrics by MetricsController.
 *
 * Counters that interceptors / guards / consumers call:
 *   requests_total{route,status,tenant}     — one per HTTP response
 *   rate_limit_rejections_total{tenant}     — one per 429 from RateLimitGuard
 *   events_published_total{tenant}          — one per RabbitMQ publish
 *   events_persisted_total                  — one per worker batch INSERT
 *
 * Gauges:
 *   rabbitmq_queue_depth{queue}             — polled snapshot from the worker
 *
 * Histograms:
 *   request_duration_ms{route,status}       — p50/p95/p99 via buckets
 *   claude_input_tokens{cache_state}        — cached vs uncached input tokens
 */
@Injectable()
export class MetricsService {
  private readonly log = new Logger(MetricsService.name);
  readonly registry = new Registry();

  // HTTP
  readonly requestsTotal: Counter<string>;
  readonly requestDurationMs: Histogram<string>;

  // Rate limiter
  readonly rateLimitRejectionsTotal: Counter<string>;

  // Ingest pipeline
  readonly eventsPublishedTotal: Counter<string>;
  readonly eventsPersistedTotal: Counter<string>;
  readonly rabbitmqQueueDepth: Gauge<string>;

  // Claude
  readonly claudeTokens: Histogram<string>;

  constructor() {
    this.registry.setDefaultLabels({ app: 'metered-billing-engine' });
    collectDefaultMetrics({ register: this.registry });

    this.requestsTotal = new Counter({
      name: 'mbe_requests_total',
      help: 'HTTP requests by route, method, and status.',
      labelNames: ['route', 'method', 'status', 'tenant'] as const,
      registers: [this.registry],
    });

    this.requestDurationMs = new Histogram({
      name: 'mbe_request_duration_ms',
      help: 'HTTP request duration in milliseconds.',
      labelNames: ['route', 'method', 'status'] as const,
      buckets: [1, 2, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000],
      registers: [this.registry],
    });

    this.rateLimitRejectionsTotal = new Counter({
      name: 'mbe_rate_limit_rejections_total',
      help: 'Requests rejected by the Redis sliding-window rate limiter.',
      labelNames: ['tenant', 'route'] as const,
      registers: [this.registry],
    });

    this.eventsPublishedTotal = new Counter({
      name: 'mbe_events_published_total',
      help: 'Usage events published to RabbitMQ by the API.',
      labelNames: ['tenant'] as const,
      registers: [this.registry],
    });

    this.eventsPersistedTotal = new Counter({
      name: 'mbe_events_persisted_total',
      help: 'Usage events successfully bulk-inserted by the batch worker.',
      registers: [this.registry],
    });

    this.rabbitmqQueueDepth = new Gauge({
      name: 'mbe_rabbitmq_queue_depth',
      help: 'Worker-observed queue depth for the ingest queue.',
      labelNames: ['queue'] as const,
      registers: [this.registry],
    });

    this.claudeTokens = new Histogram({
      name: 'mbe_claude_input_tokens',
      help: 'Claude API input tokens split by cache state.',
      labelNames: ['state'] as const, // 'cache_read' | 'cache_write' | 'uncached' | 'output'
      buckets: [10, 50, 100, 500, 1000, 5000, 10000, 50000, 100000],
      registers: [this.registry],
    });

    this.log.log('metrics registry initialized');
  }
}
