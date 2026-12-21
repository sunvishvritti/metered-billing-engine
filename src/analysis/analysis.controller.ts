import {
  Body,
  Controller,
  Post,
  UseGuards,
} from '@nestjs/common';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { ApiKeyGuard } from '../tenant/api-key.guard.js';
import { AnomalyDetectorService } from './anomaly-detector.service.js';
import { UsageSummaryService } from './usage-summary.service.js';

class AnalyzeDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(30)
  windowDays?: number;
}

@Controller('v1/analyze')
@UseGuards(ApiKeyGuard)
export class AnalysisController {
  constructor(
    private readonly summary: UsageSummaryService,
    private readonly anomaly: AnomalyDetectorService,
  ) {}

  @Post('tenant-usage')
  async analyze(@Body() dto: AnalyzeDto) {
    const windowDays = dto.windowDays ?? 7;
    const usage = await this.summary.forCurrentTenant(windowDays);
    const report = await this.anomaly.analyze(usage);
    return { usage, report };
  }
}
