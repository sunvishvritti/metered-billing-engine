import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RateLimitGuard } from '../rate-limit/rate-limit.guard.js';
import { ApiKeyGuard } from '../tenant/api-key.guard.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { EventsService } from './events.service.js';

@Controller('v1/events')
@UseGuards(ApiKeyGuard, RateLimitGuard)
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @HttpCode(202)
  create(@Body() dto: CreateEventDto) {
    return this.events.create(dto);
  }

  @Get()
  list() {
    return this.events.listRecent();
  }
}
