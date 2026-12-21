import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

export interface ResponseEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    took: number;
  };
}

/**
 * Wraps every successful handler return in:
 *   { data: <handler return>, meta: { requestId, took } }
 *
 * `took` is wall-clock ms from the moment this interceptor ran to the moment
 * the handler resolved — close to the real handler latency (middleware +
 * guard are NOT counted).
 */
@Injectable()
export class ResponseEnvelopeInterceptor<T>
  implements NestInterceptor<T, ResponseEnvelope<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ResponseEnvelope<T>> {
    const start = performance.now();
    const req = context.switchToHttp().getRequest<{ id?: string }>();

    return next.handle().pipe(
      map((data) => ({
        data,
        meta: {
          requestId: req.id ?? 'unknown',
          took: Math.round((performance.now() - start) * 1000) / 1000, // sub-ms precision
        },
      })),
    );
  }
}
