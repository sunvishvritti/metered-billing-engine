import { Module } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { ClsService } from 'nestjs-cls';
import { LoggerModule as PinoLoggerModule } from 'nestjs-pino';
import { TENANT_ID } from '../tenant/tenant-context.js';

/**
 * Structured logging via pino.
 * - Every log line carries a `reqId` (from X-Request-Id header, or generated).
 * - Every log line carries `tenantId` once the guard has set it in CLS.
 * - JSON output in all environments so Datadog / Loki / jq can filter cleanly.
 */
@Module({
  imports: [
    PinoLoggerModule.forRootAsync({
      inject: [ClsService],
      useFactory: (cls: ClsService) => ({
        pinoHttp: {
          level: process.env.LOG_LEVEL ?? 'info',

          // Use upstream request id if present, else generate one.
          genReqId: (req: IncomingMessage, res: ServerResponse) => {
            const existing =
              (req.headers['x-request-id'] as string | undefined) ??
              randomUUID();
            res.setHeader('X-Request-Id', existing);
            return existing;
          },

          // Fields to attach to every log line emitted during the request.
          customProps: () => ({
            tenantId: cls.get<string>(TENANT_ID) ?? null,
          }),

          // Trim noisy defaults.
          autoLogging: {
            ignore: (req) => req.url === '/healthz',
          },
          serializers: {
            req: (req) => ({
              id: req.id,
              method: req.method,
              url: req.url,
            }),
            res: (res) => ({ statusCode: res.statusCode }),
          },
        },
      }),
    }),
  ],
})
export class LoggerModule {}
