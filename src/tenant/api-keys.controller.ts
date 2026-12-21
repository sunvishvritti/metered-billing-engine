import {
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { ClsService } from 'nestjs-cls';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { hashApiKey } from './api-key.utils.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { TENANT_ID } from './tenant-context.js';

interface KeyListRow {
  id: string;
  prefix: string;
  created_at: string;
  revoked_at: string | null;
}

/**
 * All routes require an existing valid X-Api-Key (ApiKeyGuard resolves tenant).
 */
@Controller('v1/api-keys')
@UseGuards(ApiKeyGuard)
export class ApiKeysController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly cls: ClsService,
  ) {}

  @Get()
  async list() {
    const tenantId = this.cls.get<string>(TENANT_ID)!;
    // We don't store a prefix separately — show a masked preview using the
    // hash so the admin can tell which revoked key is which.
    const rows: KeyListRow[] = await this.dataSource.query(
      `SELECT id, 'mbe_live_•••' || SUBSTRING(key_hash, 1, 6) AS prefix,
              created_at, revoked_at
       FROM api_keys
       WHERE tenant_id = $1
       ORDER BY created_at DESC`,
      [tenantId],
    );
    return rows.map((r) => ({
      id: r.id,
      prefix: r.prefix,
      createdAt: r.created_at,
      revokedAt: r.revoked_at,
      active: r.revoked_at === null,
    }));
  }

  @Post()
  async create() {
    const tenantId = this.cls.get<string>(TENANT_ID)!;
    const apiKey = `mbe_live_${randomBytes(24).toString('base64url')}`;
    const [row] = await this.dataSource.query<Array<{ id: string }>>(
      `INSERT INTO api_keys (tenant_id, key_hash) VALUES ($1, $2) RETURNING id`,
      [tenantId, hashApiKey(apiKey)],
    );
    return { id: row.id, apiKey }; // plaintext returned ONCE
  }

  @Delete(':id')
  async revoke(@Param('id') id: string) {
    const tenantId = this.cls.get<string>(TENANT_ID)!;
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `UPDATE api_keys SET revoked_at = now()
       WHERE id = $1 AND tenant_id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [id, tenantId],
    );
    if (rows.length === 0) {
      throw new NotFoundException('API key not found or already revoked');
    }
    return { id, revoked: true };
  }
}
