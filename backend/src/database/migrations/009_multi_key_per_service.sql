-- Allow multiple API keys (slots) per (team, service) so the waterfall can
-- rotate to a backup key when the active one runs out of credits. Each row
-- represents one provider account (identified by the account_email the user
-- used to sign up with that provider).

ALTER TABLE api_credentials
  ADD COLUMN IF NOT EXISTS account_email VARCHAR(255),
  ADD COLUMN IF NOT EXISTS priority INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS exhausted_at TIMESTAMPTZ;

-- Backfill account_email for any pre-existing rows so the new uniqueness
-- constraint can be applied without losing data.
UPDATE api_credentials
   SET account_email = 'legacy-' || id::text || '@unknown'
 WHERE account_email IS NULL;

ALTER TABLE api_credentials
  ALTER COLUMN account_email SET NOT NULL;

ALTER TABLE api_credentials
  DROP CONSTRAINT IF EXISTS api_credentials_team_id_service_name_key;

ALTER TABLE api_credentials
  ADD CONSTRAINT api_credentials_team_service_email_key
  UNIQUE (team_id, service_name, account_email);

CREATE INDEX IF NOT EXISTS idx_credentials_lookup
  ON api_credentials(team_id, service_name, is_active, priority);
