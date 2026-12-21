import { Module } from '@nestjs/common';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { TenantModule } from '../tenant/tenant.module.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TenantModule, RateLimitModule],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
