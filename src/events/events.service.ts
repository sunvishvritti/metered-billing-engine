import { Injectable } from '@nestjs/common';
import { UsageEvent } from '../tenant/entities/usage-event.entity.js';
import { TenantRunner } from '../tenant/tenant-runner.service.js';
import { CreateEventDto } from './dto/create-event.dto.js';

@Injectable()
export class EventsService {
  constructor(private readonly tenantRunner: TenantRunner) {}

  /**
   * Inserts a usage event for the current tenant.
   * The tenant_id is injected by RLS context — we never pass it explicitly.
   * If RLS context is missing, TenantRunner throws 401.
   */
  async create(dto: CreateEventDto) {
    return this.tenantRunner.run(async (em) => {
      // We intentionally do NOT set tenant_id on the insert.
      // Postgres will refuse the insert unless tenant_id matches
      // app.current_tenant (WITH CHECK), so we fetch it from the setting.
      const [row] = await em.query<Array<{ id: string; created_at: string }>>(
        `INSERT INTO usage_events (tenant_id, endpoint, metadata)
         VALUES (current_setting('app.current_tenant')::uuid, $1, $2)
         RETURNING id, created_at`,
        [dto.endpoint, dto.metadata ?? null],
      );
      return row;
    });
  }

  async listRecent() {
    return this.tenantRunner.run(async (em) => {
      return em.query<Array<UsageEvent>>(
        `SELECT id, endpoint, metadata, created_at
         FROM usage_events
         ORDER BY created_at DESC
         LIMIT 20`,
      );
    });
  }
}
