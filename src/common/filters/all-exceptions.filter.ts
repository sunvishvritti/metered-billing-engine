import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

interface ErrorEnvelope {
  error: {
    code: string;
    message: string | string[];
    statusCode: number;
  };
  meta: {
    requestId: string;
  };
}

/**
 * Global exception filter. Guarantees every error response has the same shape:
 *   { error: { code, message, statusCode }, meta: { requestId } }
 *
 * Internal errors (anything not a NestJS HttpException) get a generic message
 * so stack traces and library internals never leak to clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const requestId = req.id ?? 'unknown';

    const body = this.toEnvelope(exception, requestId);
    res.status(body.error.statusCode).json(body);

    // Log server-side details for 5xx only.
    if (body.error.statusCode >= 500) {
      this.logger.error(
        {
          requestId,
          path: req.url,
          err: exception instanceof Error ? exception.stack : exception,
        },
        'unhandled exception',
      );
    }
  }

  private toEnvelope(exception: unknown, requestId: string): ErrorEnvelope {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const resp = exception.getResponse();

      // NestJS wraps string + object responses. Normalize.
      const message =
        typeof resp === 'string'
          ? resp
          : (resp as { message?: string | string[] }).message ??
            exception.message;

      const code =
        typeof resp === 'object' && 'error' in resp
          ? ((resp as { error: string }).error)
          : HttpStatus[statusCode] ?? 'Error';

      return {
        error: { code, message, statusCode },
        meta: { requestId },
      };
    }

    // Unknown / programming error — never leak details.
    return {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        statusCode: 500,
      },
      meta: { requestId },
    };
  }
}
