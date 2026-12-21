-- ============================================================
-- Migration 004: add event_id for idempotent ingest from RabbitMQ.
--
-- The API generates event_id when it publishes. The worker's bulk insert
-- uses ON CONFLICT (event_id) DO NOTHING so redelivery of the same message
-- never double-bills.
-- ============================================================

ALTER TABLE usage_events
  ADD COLUMN IF NOT EXISTS event_id UUID;

-- Backfill is unnecessary on dev data; add the constraint now.
UPDATE usage_events SET event_id = gen_random_uuid() WHERE event_id IS NULL;

ALTER TABLE usage_events
  ALTER COLUMN event_id SET NOT NULL;

ALTER TABLE usage_events
  ADD CONSTRAINT usage_events_event_id_key UNIQUE (event_id);
