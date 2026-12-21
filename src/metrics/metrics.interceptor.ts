import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { Observable, tap } from 'rxjs';
import { TENANT_ID } from '../tenant/tenant-context.js';
import { MetricsService } from './metrics.service.js';

/**
 * Global interceptor that increments requests_total and observes
 * request_duration_ms for every HTTP response (success AND error).
 */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(
    private readonly metrics: MetricsService,
    private readonly cls: ClsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{ method: string; route?: { path?: string }; url: string }>();
    const res = context.switchToHttp().getResponse<{ statusCode: number }>();
    const start = performance.now();

    const record = (status: number) => {
      const took = performance.now() - start;
      const route =
        req.route?.path ??
        req.url.split('?')[0].replace(/\/[0-9a-f-]{32,}/g, '/:id');
      const tenant = this.cls.get<string>(TENANT_ID) ?? 'anon';
      this.metrics.requestsTotal.inc({
        route,
        method: req.method,
        status: String(status),
        tenant,
      });
      this.metrics.requestDurationMs.observe(
        { route, method: req.method, status: String(status) },
        took,
      );
    };

    return next.handle().pipe(
      tap({
        next: () => record(res.statusCode ?? 200),
        error: (err: { status?: number }) => record(err?.status ?? 500),
      }),
    );
  }
}
