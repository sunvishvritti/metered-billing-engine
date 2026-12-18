import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { DataSource } from 'typeorm';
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
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cls: ClsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const apiKey: string | undefined = req.headers['x-api-key'];

    if (!apiKey) throw new UnauthorizedException('Missing X-Api-Key header');

    const rows: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT tenant_id
       FROM api_keys
       WHERE key_hash = $1 AND revoked_at IS NULL
       LIMIT 1`,
      [apiKey], // in reality we'd hash the incoming key; plain text for now
    );

    const match = rows[0];
    if (!match) throw new UnauthorizedException('Invalid API key');

    this.cls.set(TENANT_ID, match.tenant_id);
    return true;
  }
}
