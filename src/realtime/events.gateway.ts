import { Inject, Logger, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { Server, Socket } from 'socket.io';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { REDIS } from '../redis/redis.module.js';
import type { UsageEventMessage } from '../messaging/event-publisher.service.js';

/**
 * Real-time ingest gateway.
 *
 * - Clients connect with X-Api-Key (header OR socket.handshake.auth.apiKey).
 * - Gateway resolves the key -> tenant_id and joins a tenant-scoped room.
 * - All usage events for that tenant are fanned out to connected sockets.
 *
 * Scales horizontally via the Redis adapter — if there are N Node instances,
 * an event published on instance A still reaches a subscriber on instance B.
 */
@WebSocketGateway({
  cors: {
    origin: true, // dev-permissive; prod would pin domains
    credentials: true,
  },
  path: '/socket.io',
})
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit
{
  private readonly log = new Logger(EventsGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit() {
    // nothing — connection handled in afterInit
  }

  afterInit(server: Server) {
    // Attach Redis adapter for multi-node fanout.
    // Must duplicate() the ioredis client because the adapter does its own
    // subscribe calls.
    const pub = this.redis.duplicate();
    const sub = this.redis.duplicate();
    server.adapter(createAdapter(pub, sub));
    this.log.log('socket.io Redis adapter attached');
  }

  async handleConnection(client: Socket) {
    const rawKey =
      (client.handshake.auth?.apiKey as string | undefined) ??
      (client.handshake.headers['x-api-key'] as string | undefined);

    if (!rawKey) {
      client.emit('error', { code: 'MissingApiKey' });
      client.disconnect(true);
      return;
    }

    const hashed = createHash('sha256').update(rawKey).digest('hex');
    const cacheKey = `ak:${hashed}`;
    let tenantId = await this.redis.get(cacheKey);

    if (!tenantId) {
      // Cache miss — look up directly, same as ApiKeyGuard's cold path.
      const rows: Array<{ tenant_id: string }> = await this.dataSource.query(
        `SELECT tenant_id FROM api_keys
         WHERE key_hash = $1 AND revoked_at IS NULL
         LIMIT 1`,
        [hashed],
      );
      if (rows.length === 0) {
        client.emit('error', { code: 'Unauthorized' });
        client.disconnect(true);
        return;
      }
      tenantId = rows[0].tenant_id;
      await this.redis.set(cacheKey, tenantId, 'EX', 300);
    }

    const room = `tenant:${tenantId}`;
    await client.join(room);
    client.data.tenantId = tenantId;
    this.log.log(`socket ${client.id} joined ${room}`);

    client.emit('connected', { tenantId });
  }

  handleDisconnect(client: Socket) {
    if (client.data?.tenantId) {
      this.log.log(
        `socket ${client.id} left tenant:${client.data.tenantId}`,
      );
    }
  }

  /**
   * Called by EventsService right after it publishes to RabbitMQ.
   * Broadcasts to everyone subscribed to that tenant.
   */
  broadcastUsageEvent(event: UsageEventMessage) {
    this.server
      ?.to(`tenant:${event.tenantId}`)
      .emit('usage.event', event);
  }
}
