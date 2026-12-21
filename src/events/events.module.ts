import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import { RealtimeModule } from '../realtime/realtime.module.js';
import { TenantModule } from '../tenant/tenant.module.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TenantModule, RateLimitModule, MessagingModule, RealtimeModule],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
