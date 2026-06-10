-- Add last_verified_at to contacts table
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;
