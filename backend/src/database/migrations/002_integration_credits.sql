-- Per-integration credit tracking populated from provider account APIs.
ALTER TABLE api_credentials
  ADD COLUMN IF NOT EXISTS credits_used INT,
  ADD COLUMN IF NOT EXISTS credits_remaining INT,
  ADD COLUMN IF NOT EXISTS credits_limit INT,
  ADD COLUMN IF NOT EXISTS plan_name VARCHAR(100),
  ADD COLUMN IF NOT EXISTS usage_refreshed_at TIMESTAMPTZ;
