import { Module } from '@nestjs/common';
import { TenantModule } from '../tenant/tenant.module.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';

@Module({
  imports: [TenantModule],
  controllers: [EventsController],
  providers: [EventsService],
})
export class EventsModule {}
