import Anthropic from '@anthropic-ai/sdk';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TenantModule } from '../tenant/tenant.module.js';
import { AnalysisController } from './analysis.controller.js';
import { AnomalyDetectorService, ANTHROPIC } from './anomaly-detector.service.js';
import { UsageSummaryService } from './usage-summary.service.js';

@Module({
  imports: [TenantModule],
  controllers: [AnalysisController],
  providers: [
    UsageSummaryService,
    AnomalyDetectorService,
    {
      provide: ANTHROPIC,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const apiKey = config.get<string>('ANTHROPIC_API_KEY');
        if (!apiKey) return null;
        return new Anthropic({ apiKey });
      },
    },
  ],
  exports: [UsageSummaryService, AnomalyDetectorService],
})
export class AnalysisModule {}
