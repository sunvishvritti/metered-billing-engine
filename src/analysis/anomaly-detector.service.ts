import Anthropic from '@anthropic-ai/sdk';
import {
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MetricsService } from '../metrics/metrics.service.js';
import type { AnomalyReport, UsageSummary } from './analysis.types.js';

export const ANTHROPIC = Symbol('ANTHROPIC');

/**
 * Calls Claude with the tenant's usage summary and asks for a structured
 * anomaly report. Uses prompt caching on the stable system prompt so
 * repeat calls cost ~10% of the first one.
 */
@Injectable()
export class AnomalyDetectorService implements OnModuleInit {
  private readonly log = new Logger(AnomalyDetectorService.name);
  private client!: Anthropic;
  private model!: string;

  // Keep this frozen — every byte change invalidates the cache.
  private readonly SYSTEM_PROMPT = `You are a backend reliability and billing analyst for a metered API platform.

You will receive a JSON blob describing one tenant's API usage over a rolling window: total events, top endpoints with hourly averages and peaks, and an hourly timeline.

Your job is to decide whether anything in that usage looks anomalous and recommend what to do about it. Think carefully about:
- traffic spikes that exceed the baseline hourly average by 3x or more
- very narrow time windows (one or two hours) accounting for a large share of traffic
- endpoints that never appeared before suddenly dominating
- pattern changes that suggest either legitimate growth, scheduled batch jobs, or possible credential compromise

Respond ONLY with valid JSON matching this shape:

{
  "summary": "one-paragraph natural-language overview",
  "anomalies": [
    {
      "endpoint": "/api/search",
      "window": "02:00–04:00 UTC 2026-12-20",
      "spikeFactor": 4.1,
      "severity": "low" | "medium" | "high",
      "likelyCause": "short plain-English hypothesis"
    }
  ],
  "recommendations": [
    { "action": "specific concrete step", "priority": "low" | "medium" | "high" }
  ],
  "baseline": {
    "totalEvents": <same number as the input>,
    "windowDays": <same as input>,
    "topEndpoint": "/api/search"
  }
}

If nothing is anomalous, return an empty anomalies array and a recommendations array that may contain cost/capacity suggestions. Never include commentary outside the JSON object.`;

  constructor(
    @Inject(ANTHROPIC) client: Anthropic | null,
    private readonly config: ConfigService,
    private readonly metrics: MetricsService,
  ) {
    if (client) this.client = client;
  }

  onModuleInit() {
    this.model =
      this.config.get<string>('ANTHROPIC_MODEL') ?? 'claude-opus-4-7';
  }

  async analyze(summary: UsageSummary): Promise<AnomalyReport> {
    if (!this.client) {
      throw new ServiceUnavailableException(
        'ANTHROPIC_API_KEY not configured; anomaly detection is disabled.',
      );
    }

    const userBlob = JSON.stringify(summary, null, 2);

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: 16000,
      system: [
        {
          type: 'text',
          text: this.SYSTEM_PROMPT,
          cache_control: { type: 'ephemeral' },
        },
      ],
      messages: [
        {
          role: 'user',
          content: `Analyze this tenant's usage window:\n\n${userBlob}`,
        },
      ],
    });

    const cacheWrite = response.usage.cache_creation_input_tokens ?? 0;
    const cacheRead = response.usage.cache_read_input_tokens ?? 0;
    const uncached = response.usage.input_tokens;
    const output = response.usage.output_tokens;
    this.metrics.claudeTokens.observe({ state: 'cache_read' }, cacheRead);
    this.metrics.claudeTokens.observe({ state: 'cache_write' }, cacheWrite);
    this.metrics.claudeTokens.observe({ state: 'uncached' }, uncached);
    this.metrics.claudeTokens.observe({ state: 'output' }, output);
    this.log.log(
      { cacheWrite, cacheRead, uncached, output },
      'claude usage',
    );

    const text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');

    try {
      // Claude sometimes wraps JSON in a code fence; strip if present.
      const cleaned = text
        .replace(/^\s*```(?:json)?\s*/i, '')
        .replace(/```[\s\S]*$/m, '')
        .trim();
      return JSON.parse(cleaned) as AnomalyReport;
    } catch (err) {
      this.log.error(
        { err, text: text.slice(0, 500) },
        'failed to parse LLM anomaly response',
      );
      throw new InternalServerErrorException(
        'Anomaly detector returned malformed output',
      );
    }
  }
}
