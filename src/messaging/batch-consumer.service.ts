import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Channel, ConsumeMessage } from 'amqplib';
import pg from 'pg';
import { MetricsService } from '../metrics/metrics.service.js';
import type { UsageEventMessage } from './event-publisher.service.js';
import { RABBITMQ_PUBLISHER } from './rabbitmq.module.js';

/**
 * Consumes usage events from RabbitMQ in-memory, buffers up to BATCH_SIZE
 * (or BATCH_FLUSH_MS, whichever first), then performs ONE bulk INSERT
 * into usage_events with ON CONFLICT (event_id) DO NOTHING for idempotency.
 *
 * Only after the DB write succeeds do we ack the messages — that is what
 * makes this crash-safe. If the process dies between consuming and acking,
 * RabbitMQ redelivers to another worker (or the same one on restart).
 */
@Injectable()
export class BatchConsumerService implements OnModuleInit {
  private readonly log = new Logger(BatchConsumerService.name);
  private buffer: Array<{ msg: ConsumeMessage; parsed: UsageEventMessage }> = [];
  private flushTimer: NodeJS.Timeout | null = null;
  private batchSize!: number;
  private flushMs!: number;
  private pool!: pg.Pool;

  constructor(
    @Inject(RABBITMQ_PUBLISHER)
    private readonly rmq: { channel: Channel },
    private readonly config: ConfigService,
    private readonly metrics: MetricsService,
  ) {}

  async onModuleInit() {
    // Dedicated pool for the worker — connects as the trusted role so it can
    // write for all tenants in one batch without RLS context.
    this.pool = new pg.Pool({
      host: this.config.get<string>('DB_HOST'),
      port: Number(this.config.get('DB_PORT')),
      database: this.config.get<string>('DB_NAME'),
      user: this.config.get<string>('WORKER_DB_USER'),
      password: this.config.get<string>('WORKER_DB_PASSWORD'),
      max: 10,
    });

    const queue = this.config.get<string>('RABBITMQ_QUEUE')!;
    const prefetch = Number(this.config.get('RABBITMQ_PREFETCH', 100));
    this.batchSize = Number(this.config.get('BATCH_SIZE', 100));
    this.flushMs = Number(this.config.get('BATCH_FLUSH_MS', 250));

    await this.rmq.channel.prefetch(prefetch);
    await this.rmq.channel.consume(
      queue,
      (msg) => {
        if (!msg) return;
        try {
          const parsed = JSON.parse(
            msg.content.toString(),
          ) as UsageEventMessage;
          this.buffer.push({ msg, parsed });
          if (this.buffer.length >= this.batchSize) void this.flush();
          else this.scheduleFlush();
        } catch (err) {
          this.log.error({ err }, 'failed to parse message — sending to DLQ');
          this.rmq.channel.nack(msg, false, false); // discard → DLQ
        }
      },
      { noAck: false },
    );

    this.log.log(`consumer ready: queue=${queue} prefetch=${prefetch} batch=${this.batchSize}/${this.flushMs}ms`);
  }

  private scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), this.flushMs);
  }

  private async flush() {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.buffer.length === 0) return;

    const batch = this.buffer;
    this.buffer = [];

    const values: unknown[] = [];
    const placeholders: string[] = [];
    batch.forEach(({ parsed }, i) => {
      const o = i * 5;
      placeholders.push(
        `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5})`,
      );
      values.push(
        parsed.eventId,
        parsed.tenantId,
        parsed.endpoint,
        parsed.metadata ? JSON.stringify(parsed.metadata) : null,
        parsed.occurredAt,
      );
    });

    try {
      await this.pool.query(
        `INSERT INTO usage_events (event_id, tenant_id, endpoint, metadata, created_at)
         VALUES ${placeholders.join(',')}
         ON CONFLICT (event_id) DO NOTHING`,
        values,
      );
      // ack all messages in the batch
      for (const { msg } of batch) this.rmq.channel.ack(msg);
      this.metrics.eventsPersistedTotal.inc(batch.length);
    } catch (err) {
      this.log.error({ err, batchSize: batch.length }, 'batch insert failed; nacking for redelivery');
      // nack without requeue only once; RabbitMQ will route to DLQ via dead-letter config
      // Here we requeue once so a transient blip doesn't dump billing data to DLQ.
      for (const { msg } of batch) this.rmq.channel.nack(msg, false, true);
    }
  }
}
