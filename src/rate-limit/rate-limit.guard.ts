import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { ClsService } from 'nestjs-cls';
import { MetricsService } from '../metrics/metrics.service.js';
import { TENANT_ID } from '../tenant/tenant-context.js';
import { RateLimitService } from './rate-limit.service.js';

/**
 * Per-tenant, per-endpoint rate limit.
 *
 * Runs AFTER ApiKeyGuard in the guard chain so cls.get(TENANT_ID) is set.
 *
 * Current limits (hardcoded — tomorrow we move to a tiers table):
 *   60 requests per minute, per (tenant, endpoint).
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly WINDOW_MS = Number(process.env.RL_WINDOW_MS ?? 60_000);
  private readonly LIMIT = Number(process.env.RL_LIMIT ?? 60);

  constructor(
    private readonly rateLimit: RateLimitService,
    private readonly cls: ClsService,
    private readonly metrics: MetricsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const tenantId = this.cls.get<string>(TENANT_ID);
    if (!tenantId) return true; // ApiKeyGuard handles missing auth

    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();

    const result = await this.rateLimit.check({
      tenantId,
      endpoint: req.path,
      windowMs: this.WINDOW_MS,
      limit: this.LIMIT,
    });

    // Standard rate-limit headers (per IETF draft)
    res.setHeader('X-RateLimit-Limit', this.LIMIT.toString());
    res.setHeader(
      'X-RateLimit-Remaining',
      Math.max(0, this.LIMIT - result.count).toString(),
    );

    if (!result.allowed) {
      this.metrics.rateLimitRejectionsTotal.inc({ tenant: tenantId, route: req.path });
      res.setHeader(
        'Retry-After',
        Math.ceil(result.retryAfterMs / 1000).toString(),
      );
      throw new HttpException(
        {
          error: 'TooManyRequests',
          message: `Rate limit exceeded. Retry in ${result.retryAfterMs}ms.`,
          retryAfterMs: result.retryAfterMs,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
