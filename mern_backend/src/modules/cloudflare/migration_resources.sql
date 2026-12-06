-- Migration: widen services.service_type CHECK constraint to allow 'resource'
-- nodes (Cloudflare R2, D1, KV, TURN, Tunnels, etc.).
-- Safe to run multiple times (idempotent).

DO $$
DECLARE
  bad_types TEXT;
BEGIN
  SELECT string_agg(DISTINCT service_type, ', ') INTO bad_types
  FROM services
  WHERE service_type NOT IN ('backend', 'frontend', 'database', 'resource');

  IF bad_types IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot tighten services_service_type_check; unexpected values present: %', bad_types;
  END IF;
END $$;

ALTER TABLE services
  DROP CONSTRAINT IF EXISTS services_service_type_check;

ALTER TABLE services
  ADD CONSTRAINT services_service_type_check
  CHECK (service_type IN ('backend', 'frontend', 'database', 'resource'));
