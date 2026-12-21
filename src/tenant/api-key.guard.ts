import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Redis } from 'ioredis';
import { ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';
import { REDIS } from '../redis/redis.module.js';
import { hashApiKey } from './api-key.utils.js';
import { TENANT_ID } from './tenant-context.js';

/**
 * Looks up the X-Api-Key header, finds the owning tenant, and stashes the
 * tenant_id in the per-request CLS store. Downstream services read it from
 * CLS to open RLS-scoped transactions.
 *
 * api_keys is NOT subject to RLS (see migration 003) — it's the bootstrap
 * lookup table. Keys are stored as hashes in production, so listing them
 * doesn't leak usable credentials.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  // 5-min TTL: short enough that revocations propagate quickly, long enough to
  // drop the DB lookup from the hot path for all repeat callers.
  private readonly CACHE_TTL_SEC = 300;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS) private readonly redis: Redis,
    private readonly cls: ClsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const apiKey: string | undefined = req.headers['x-api-key'];

    if (!apiKey) throw new UnauthorizedException('Missing X-Api-Key header');

    const hashed = hashApiKey(apiKey);
    const cacheKey = `ak:${hashed}`;

    // 1. Fast path — cache hit
    let tenantId = await this.redis.get(cacheKey);

    // 2. Cold path — fall back to DB and cache the result
    if (!tenantId) {
      const rows: Array<{ tenant_id: string }> = await this.dataSource.query(
        `SELECT tenant_id
         FROM api_keys
         WHERE key_hash = $1 AND revoked_at IS NULL
         LIMIT 1`,
        [hashed],
      );
      const match = rows[0];
      if (!match) throw new UnauthorizedException('Invalid API key');
      tenantId = match.tenant_id;
      await this.redis.set(cacheKey, tenantId, 'EX', this.CACHE_TTL_SEC);
    }

    this.cls.set(TENANT_ID, tenantId);
    return true;
  }
}
