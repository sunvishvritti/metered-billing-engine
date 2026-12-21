import { createHash } from 'node:crypto';

/**
 * Hash an API key for storage / lookup.
 *
 * SHA-256, not bcrypt/argon2 — API keys are high-entropy random strings, so
 * brute-force is already infeasible. What we need is a FAST, DETERMINISTIC
 * hash so the guard can do a single indexed lookup. bcrypt would be ~100ms
 * per request and non-deterministic (random salt) which breaks lookup.
 *
 * Same pattern used by GitHub, Stripe, OpenAI, Anthropic.
 */
export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}
