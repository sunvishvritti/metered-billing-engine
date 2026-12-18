import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource, EntityManager } from 'typeorm';
import { TENANT_ID } from './tenant-context.js';

/**
 * Runs a block of DB work inside a transaction with `SET LOCAL app.current_tenant`.
 * After this runs, every query inside `work` is RLS-isolated to that tenant.
 *
 * SET LOCAL (not SET) is critical: the value is scoped to the transaction,
 * so the pooled connection does not carry it into the next request.
 */
@Injectable()
export class TenantRunner {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cls: ClsService,
  ) {}

  async run<T>(work: (em: EntityManager) => Promise<T>): Promise<T> {
    const tenantId = this.cls.get<string>(TENANT_ID);
    if (!tenantId) {
      throw new UnauthorizedException('No tenant context on this request');
    }

    return this.dataSource.transaction(async (em) => {
      // set_config(..., true) = transaction-local, parameterized-safe
      // (equivalent to SET LOCAL but accepts bind params).
      await em.query(`SELECT set_config('app.current_tenant', $1, true)`, [
        tenantId,
      ]);
      return work(em);
    });
  }
}
