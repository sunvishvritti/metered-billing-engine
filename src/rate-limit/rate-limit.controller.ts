import { Controller, Get, UseGuards } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import type { Redis } from 'ioredis';
import { ClsService } from 'nestjs-cls';
import { REDIS } from '../redis/redis.module.js';
import { ApiKeyGuard } from '../tenant/api-key.guard.js';
import { TENANT_ID } from '../tenant/tenant-context.js';

/**
 * Reports the current sliding-window usage against the limit, for the
 * (tenant, POST /v1/events) bucket. Used by the dashboard to show a bar.
 */
@Controller('v1/rate-limit')
@UseGuards(ApiKeyGuard)
export class RateLimitController {
  private readonly WINDOW_MS = Number(process.env.RL_WINDOW_MS ?? 60_000);
  private readonly LIMIT = Number(process.env.RL_LIMIT ?? 60);

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    private readonly cls: ClsService,
  ) {}

  @Get('status')
  async status() {
    const tenantId = this.cls.get<string>(TENANT_ID)!;
    const key = `rl:${tenantId}:/v1/events`;
    const now = Date.now();

    // Count entries in the active window
    const count = (await this.redis.zcount(
      key,
      now - this.WINDOW_MS,
      '+inf',
    )) as number;

    return {
      windowMs: this.WINDOW_MS,
      limit: this.LIMIT,
      used: count,
      remaining: Math.max(0, this.LIMIT - count),
      resetInMs: this.WINDOW_MS, // worst-case; the UI treats it as "in the next minute"
    };
  }
}
