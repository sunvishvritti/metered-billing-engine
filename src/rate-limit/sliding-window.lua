-- Sliding-window rate limiter (log variant) using a Redis sorted set.
--
-- Call with:
--   KEYS[1] = ZSET key for this (tenant, endpoint) pair
--   ARGV[1] = now in milliseconds
--   ARGV[2] = window in milliseconds
--   ARGV[3] = limit (max requests allowed in the window)
--   ARGV[4] = a unique member for this request (e.g., uuid)
--
-- Returns an array:
--   [allowed (1 or 0), count_in_window, retry_after_ms]
--
-- Atomicity: Redis runs this entire script as one command. No other
-- client can interleave between the ZREMRANGEBYSCORE, ZCARD, and ZADD.
-- That is the race condition the Lua script closes.

local key    = KEYS[1]
local now    = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit  = tonumber(ARGV[3])
local member = ARGV[4]

-- 1. Drop entries older than (now - window). These are outside the sliding
--    window and no longer count toward the quota.
redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)

-- 2. Count what's left — how many requests this tenant has made in the
--    last `window` ms.
local count = redis.call('ZCARD', key)

if count < limit then
  -- Under the limit: record this request and allow it.
  redis.call('ZADD', key, now, member)
  -- TTL slightly longer than the window so the key eventually expires
  -- for tenants that go idle. +1 to avoid 0-ms rounding issues.
  redis.call('PEXPIRE', key, window + 1)
  return { 1, count + 1, 0 }
else
  -- Over the limit: find the oldest entry's timestamp; retry_after is
  -- how long until that entry ages out.
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local retry_after = window
  if oldest[2] ~= nil then
    retry_after = (tonumber(oldest[2]) + window) - now
    if retry_after < 0 then retry_after = 0 end
  end
  return { 0, count, retry_after }
end
