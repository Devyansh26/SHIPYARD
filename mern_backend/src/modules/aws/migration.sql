-- Add AWS without discarding any provider value already supported by SHIPYARD.
-- Apply once to existing PostgreSQL databases; schema.sql only creates new tables.
BEGIN;

DO $$
DECLARE offenders text;
BEGIN
  SELECT string_agg(DISTINCT provider_type, ', ')
    INTO offenders
    FROM provider_connections
   WHERE provider_type NOT IN
     ('vercel', 'render', 'railway', 'cloudflare', 'azure', 'aws', 'aws_amplify_github', 'neon', 'atlas', 'homelab');
  IF offenders IS NOT NULL THEN
    RAISE EXCEPTION
      'provider_connections contains unsupported provider_type value(s): %. Add them to this migration and schema.sql before applying.',
      offenders;
  END IF;
END $$;

ALTER TABLE provider_connections
  DROP CONSTRAINT IF EXISTS provider_connections_provider_type_check;

ALTER TABLE provider_connections
  ADD CONSTRAINT provider_connections_provider_type_check
  CHECK (provider_type IN
    ('vercel', 'render', 'railway', 'cloudflare', 'azure', 'aws', 'aws_amplify_github', 'neon', 'atlas', 'homelab'));

COMMIT;
