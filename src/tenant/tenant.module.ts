import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApiKey } from './entities/api-key.entity.js';
import { Tenant } from './entities/tenant.entity.js';
import { UsageEvent } from './entities/usage-event.entity.js';
import { ApiKeyGuard } from './api-key.guard.js';
import { ApiKeysController } from './api-keys.controller.js';
import { TenantRunner } from './tenant-runner.service.js';
import { TenantsController } from './tenants.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant, ApiKey, UsageEvent])],
  controllers: [TenantsController, ApiKeysController],
  providers: [ApiKeyGuard, TenantRunner],
  exports: [ApiKeyGuard, TenantRunner, TypeOrmModule],
})
export class TenantModule {}
