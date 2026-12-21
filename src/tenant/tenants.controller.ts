import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { randomBytes } from 'node:crypto';
import { DataSource } from 'typeorm';
import { hashApiKey } from './api-key.utils.js';

class CreateTenantDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9-]+$/, { message: 'slug must be lowercase alphanumerics and hyphens' })
  @MinLength(2)
  @MaxLength(40)
  slug!: string;
}

/**
 * Public signup. Creates a tenant, mints its first API key, returns the
 * plaintext key ONCE.
 */
@Controller('v1/tenants')
export class TenantsController {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Debounced slug-availability probe for the signup form.
   * Returns both validity (format) and availability (not taken).
   */
  @Get('check-slug')
  async checkSlug(@Query('slug') slug?: string) {
    const trimmed = (slug ?? '').trim().toLowerCase();
    const isValid = /^[a-z0-9-]{2,40}$/.test(trimmed);
    if (!isValid) {
      return { slug: trimmed, valid: false, available: false };
    }
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM tenants WHERE slug = $1 LIMIT 1`,
      [trimmed],
    );
    return { slug: trimmed, valid: true, available: rows.length === 0 };
  }

  @Post()
  @HttpCode(201)
  async create(@Body() dto: CreateTenantDto) {
    const apiKey = `mbe_live_${randomBytes(24).toString('base64url')}`;
    const keyHash = hashApiKey(apiKey);

    try {
      const [tenant] = await this.dataSource.query<Array<{ id: string }>>(
        `INSERT INTO tenants (name, slug) VALUES ($1, $2) RETURNING id`,
        [dto.name, dto.slug],
      );
      await this.dataSource.query(
        `INSERT INTO api_keys (tenant_id, key_hash) VALUES ($1, $2)`,
        [tenant.id, keyHash],
      );
      return {
        tenantId: tenant.id,
        name: dto.name,
        slug: dto.slug,
        apiKey, // shown exactly once
      };
    } catch (err) {
      const msg = (err as { message?: string }).message ?? '';
      if (msg.includes('tenants_slug_key') || msg.includes('duplicate')) {
        throw new ConflictException(`slug "${dto.slug}" is already taken`);
      }
      throw err;
    }
  }
}
