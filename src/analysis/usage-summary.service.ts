import { Injectable } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { TenantRunner } from '../tenant/tenant-runner.service.js';
import { TENANT_ID } from '../tenant/tenant-context.js';
import type { EndpointStats, UsageSummary } from './analysis.types.js';

/**
 * Pulls usage stats for the current tenant from Postgres, aggregated into the
 * shape the LLM needs. Keeps the LLM prompt small and deterministic so we
 * actually hit the prompt cache.
 */
@Injectable()
export class UsageSummaryService {
  constructor(
    private readonly runner: TenantRunner,
    private readonly cls: ClsService,
  ) {}

  async forCurrentTenant(windowDays: number): Promise<UsageSummary> {
    const tenantId = this.cls.get<string>(TENANT_ID)!;

    return this.runner.run(async (em) => {
      const total = await em.query<Array<{ total: string }>>(
        `SELECT COUNT(*)::text AS total
         FROM usage_events
         WHERE created_at >= now() - ($1 || ' days')::interval`,
        [String(windowDays)],
      );
      const totalEvents = Number(total[0]?.total ?? 0);

      const perEndpoint = await em.query<
        Array<{
          endpoint: string;
          count: string;
          hourly_avg: string;
          hourly_max: string;
          max_hour: string | null;
        }>
      >(
        `WITH buckets AS (
           SELECT
             endpoint,
             date_trunc('hour', created_at) AS hour,
             COUNT(*)::float AS c
           FROM usage_events
           WHERE created_at >= now() - ($1 || ' days')::interval
           GROUP BY 1, 2
         ),
         agg AS (
           SELECT endpoint,
                  SUM(c)::text AS count,
                  AVG(c)::text AS hourly_avg,
                  MAX(c)::text AS hourly_max,
                  (ARRAY_AGG(hour ORDER BY c DESC))[1] AS max_hour
           FROM buckets
           GROUP BY endpoint
         )
         SELECT * FROM agg ORDER BY count::numeric DESC LIMIT 20`,
        [String(windowDays)],
      );

      const endpoints: EndpointStats[] = perEndpoint.map((r) => ({
        endpoint: r.endpoint,
        count: Number(r.count),
        shareOfTotal:
          totalEvents === 0 ? 0 : Number(r.count) / totalEvents,
        hourlyAvg: Number(r.hourly_avg),
        hourlyMax: Number(r.hourly_max),
        maxHour: r.max_hour ? new Date(r.max_hour).toISOString() : null,
      }));

      const hourly = await em.query<
        Array<{ hour: string; count: string }>
      >(
        `SELECT date_trunc('hour', created_at)::text AS hour,
                COUNT(*)::text AS count
         FROM usage_events
         WHERE created_at >= now() - ($1 || ' days')::interval
         GROUP BY 1
         ORDER BY 1 DESC
         LIMIT 72`,
        [String(windowDays)],
      );

      return {
        tenantId,
        windowDays,
        totalEvents,
        endpoints,
        hourlyTotals: hourly
          .map((r) => ({ hour: r.hour, count: Number(r.count) }))
          .reverse(), // ascending for the LLM to read naturally
      };
    });
  }
}
