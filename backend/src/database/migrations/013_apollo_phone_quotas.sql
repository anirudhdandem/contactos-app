-- Per-user quota on the paid Apollo phone-reveal API. Apollo credentials are
-- team-scoped, so without this table any user could disconnect+reconnect the
-- key to "reset" their usage. Tying the counter to user_id (not credential_id)
-- makes that exploit pointless.
CREATE TABLE IF NOT EXISTS apollo_phone_quotas (
  user_id      UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  quota_limit  INTEGER NOT NULL DEFAULT 10,
  used_count   INTEGER NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT apollo_phone_quotas_nonneg CHECK (quota_limit >= 0 AND used_count >= 0)
);

-- A user asks the admin for more credits. Admin reviews; on approve we
-- bump apollo_phone_quotas.quota_limit by requested_amount.
CREATE TABLE IF NOT EXISTS apollo_quota_requests (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_amount  INTEGER NOT NULL CHECK (requested_amount > 0 AND requested_amount <= 1000),
  reason            TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by       UUID REFERENCES users(id),
  reviewed_at       TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_apollo_quota_requests_pending
  ON apollo_quota_requests(created_at DESC) WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_apollo_quota_requests_user
  ON apollo_quota_requests(user_id, created_at DESC);
