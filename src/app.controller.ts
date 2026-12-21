import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  /**
   * Liveness probe. Returns 200 as long as the Node process is up.
   * Kubernetes / Docker restart policies poll this.
   */
  @Get('healthz')
  healthz() {
    return { ok: true, uptime: process.uptime() };
  }
}
