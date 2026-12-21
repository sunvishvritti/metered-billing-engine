import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';
import { EventPublisher } from '../messaging/event-publisher.service.js';
import { MetricsService } from '../metrics/metrics.service.js';
import { EventsGateway } from '../realtime/events.gateway.js';
import { UsageEvent } from '../tenant/entities/usage-event.entity.js';
import { TENANT_ID } from '../tenant/tenant-context.js';
import { TenantRunner } from '../tenant/tenant-runner.service.js';
import { CreateEventDto } from './dto/create-event.dto.js';

@Injectable()
export class EventsService {
  constructor(
    private readonly tenantRunner: TenantRunner,
    private readonly publisher: EventPublisher,
    private readonly gateway: EventsGateway,
    private readonly cls: ClsService,
    private readonly metrics: MetricsService,
  ) {}

  /**
   * Ingest path — async. Publish to RabbitMQ and return 202 immediately.
   * The batch consumer writes to Postgres out of band.
   * Also fan out to connected Socket.io clients so dashboards update instantly.
   */
  async create(dto: CreateEventDto) {
    const tenantId = this.cls.get<string>(TENANT_ID)!;
    const eventId = randomUUID();
    const message = {
      eventId,
      tenantId,
      endpoint: dto.endpoint,
      metadata: dto.metadata ?? null,
      occurredAt: new Date().toISOString(),
    };
    await this.publisher.publish(message);
    this.gateway.broadcastUsageEvent(message);
    this.metrics.eventsPublishedTotal.inc({ tenant: tenantId });
    return { eventId, accepted: true };
  }

  async listRecent() {
    return this.tenantRunner.run(async (em) => {
      return em.query<Array<UsageEvent>>(
        `SELECT id, event_id, endpoint, metadata, created_at
         FROM usage_events
         ORDER BY created_at DESC
         LIMIT 20`,
      );
    });
  }
}
