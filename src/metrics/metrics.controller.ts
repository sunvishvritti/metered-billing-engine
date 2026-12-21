import { Controller, Get, Header, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MetricsService } from './metrics.service.js';

@Controller()
export class MetricsController {
  constructor(private readonly metrics: MetricsService) {}

  /**
   * Prometheus scrape endpoint. Public + unenveloped — Prom expects
   * raw text/plain metrics, not JSON.
   */
  @Get('metrics')
  @Header('Content-Type', 'text/plain; version=0.0.4')
  async scrape(@Res({ passthrough: true }) res: Response) {
    const body = await this.metrics.registry.metrics();
    res.send(body);
    return body;
  }
}
