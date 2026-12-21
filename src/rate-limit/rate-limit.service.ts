import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { REDIS } from '../redis/redis.module.js';

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterMs: number;
}

// Sliding-window rate limiter (log variant) via Redis ZSET.
// Also kept as src/rate-limit/sliding-window.lua for standalone reading.
// Embedded here as a string so the TS build doesn't need to copy assets.
const SLIDING_WINDOW_LUA = `
local key    = KEYS[1]
local now    = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit  = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window + 1)
  return { 1, count + 1, 0 }
else
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry_after = window
  if oldest[2] ~= nil then
    retry_after = (tonumber(oldest[2]) + window) - now
    if retry_after < 0 then retry_after = 0 end
  end
  return { 0, count, retry_after }
end
`;

@Injectable()
export class RateLimitService implements OnModuleInit {
  private scriptSha!: string;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onModuleInit() {
    // EVALSHA is ~2x faster than EVAL because Redis doesn't re-parse the script.
    this.scriptSha = (await this.redis.script(
      'LOAD',
      SLIDING_WINDOW_LUA,
    )) as string;
  }

  /**
   * Check whether the (tenantId, endpoint) is allowed one more request right now.
   * Allowed → the request slot is reserved.
   * Blocked → caller should 429 with retryAfterMs.
   */
  async check(args: {
    tenantId: string;
    endpoint: string;
    windowMs: number;
    limit: number;
  }): Promise<RateLimitResult> {
    const key = `rl:${args.tenantId}:${args.endpoint}`;
    const now = Date.now();
    const member = randomUUID();

    const [allowed, count, retryAfter] = (await this.redis.evalsha(
      this.scriptSha,
      1,
      key,
      now.toString(),
      args.windowMs.toString(),
      args.limit.toString(),
      member,
    )) as [number, number, number];

    return {
      allowed: allowed === 1,
      count,
      retryAfterMs: retryAfter,
    };
  }
}
