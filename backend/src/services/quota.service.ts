import { query } from '../config/database';
import { AppError, NotFoundError } from '../utils/errors';

const DEFAULT_QUOTA = parseInt(process.env.DEFAULT_APOLLO_PHONE_QUOTA || '10', 10);

export interface ApolloPhoneQuota {
  userId: string;
  quotaLimit: number;
  usedCount: number;
  remaining: number;
}

interface QuotaRow {
  user_id: string;
  quota_limit: number;
  used_count: number;
}

function rowToQuota(row: QuotaRow): ApolloPhoneQuota {
  const limit = Number(row.quota_limit);
  const used = Number(row.used_count);
  return {
    userId: row.user_id,
    quotaLimit: limit,
    usedCount: used,
    remaining: Math.max(0, limit - used),
  };
}

export async function getOrInitQuota(userId: string): Promise<ApolloPhoneQuota> {
  const result = await query<QuotaRow>(
    `INSERT INTO apollo_phone_quotas (user_id, quota_limit, used_count)
     VALUES ($1, $2, 0)
     ON CONFLICT (user_id) DO UPDATE
       SET updated_at = apollo_phone_quotas.updated_at
     RETURNING user_id, quota_limit, used_count`,
    [userId, DEFAULT_QUOTA]
  );
  return rowToQuota(result.rows[0]);
}

/** Single UPDATE so two concurrent reveals can't race past the cap. */
export async function reserveOneCredit(userId: string): Promise<boolean> {
  await getOrInitQuota(userId); // ensure row exists
  const result = await query(
    `UPDATE apollo_phone_quotas
        SET used_count = used_count + 1,
            updated_at = NOW()
      WHERE user_id = $1
        AND used_count < quota_limit
      RETURNING used_count`,
    [userId]
  );
  return result.rowCount === 1;
}

/** Refund a reserved credit when Apollo returned no phone or errored. */
export async function refundOneCredit(userId: string): Promise<void> {
  await query(
    `UPDATE apollo_phone_quotas
        SET used_count = GREATEST(used_count - 1, 0),
            updated_at = NOW()
      WHERE user_id = $1`,
    [userId]
  );
}

export async function listTeamQuotas(teamId: string) {
  const result = await query(
    `SELECT u.id AS user_id,
            u.email,
            COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) AS name,
            u.role,
            COALESCE(q.quota_limit, $2)::int AS quota_limit,
            COALESCE(q.used_count, 0)::int   AS used_count,
            q.updated_at
       FROM users u
  LEFT JOIN apollo_phone_quotas q ON q.user_id = u.id
      WHERE u.team_id = $1
   ORDER BY name ASC`,
    [teamId, DEFAULT_QUOTA]
  );
  return result.rows.map((r: any) => ({
    userId: r.user_id,
    email: r.email,
    name: r.name,
    role: r.role,
    quotaLimit: r.quota_limit,
    usedCount: r.used_count,
    remaining: Math.max(0, r.quota_limit - r.used_count),
    updatedAt: r.updated_at,
  }));
}

export async function setUserQuotaLimit(userId: string, newLimit: number) {
  if (!Number.isFinite(newLimit) || newLimit < 0) {
    throw new AppError('quotaLimit must be a non-negative integer', 400);
  }
  const result = await query(
    `INSERT INTO apollo_phone_quotas (user_id, quota_limit, used_count)
     VALUES ($1, $2, 0)
     ON CONFLICT (user_id) DO UPDATE
       SET quota_limit = EXCLUDED.quota_limit,
           updated_at  = NOW()
     RETURNING user_id, quota_limit, used_count`,
    [userId, Math.floor(newLimit)]
  );
  if (result.rows.length === 0) throw new NotFoundError('User not found');
  return rowToQuota(result.rows[0]);
}

/**
 * Bump a user's quota_limit by the requested amount. Keeps the existing
 * used_count so the running totals stay visible to the admin and the user.
 */
export async function approveQuotaBump(userId: string, delta: number) {
  if (!Number.isFinite(delta) || delta <= 0) {
    throw new AppError('amount must be positive', 400);
  }
  // Ensure the row exists at the default first.
  await getOrInitQuota(userId);
  await query(
    `UPDATE apollo_phone_quotas
        SET quota_limit = quota_limit + $1,
            updated_at = NOW()
      WHERE user_id = $2`,
    [Math.floor(delta), userId]
  );
}

export async function createQuotaRequest(
  userId: string,
  requestedAmount: number,
  reason: string | undefined
) {
  if (!Number.isFinite(requestedAmount) || requestedAmount <= 0 || requestedAmount > 1000) {
    throw new AppError('requestedAmount must be between 1 and 1000', 400);
  }
  // Block a stack of pending requests from the same user — they should
  // wait for the admin to act on the prior one.
  const existing = await query(
    `SELECT id FROM apollo_quota_requests WHERE user_id = $1 AND status = 'pending'`,
    [userId]
  );
  if (existing.rows.length > 0) {
    throw new AppError('You already have a pending quota request', 409);
  }

  const result = await query(
    `INSERT INTO apollo_quota_requests (user_id, requested_amount, reason)
     VALUES ($1, $2, $3)
     RETURNING id, user_id, requested_amount, reason, status, created_at`,
    [userId, Math.floor(requestedAmount), reason?.trim() || null]
  );
  return result.rows[0];
}

export async function listQuotaRequestsForUser(userId: string) {
  const result = await query(
    `SELECT id, user_id, requested_amount, reason, status, reviewed_at, created_at
       FROM apollo_quota_requests
      WHERE user_id = $1
   ORDER BY created_at DESC
      LIMIT 20`,
    [userId]
  );
  return result.rows;
}

export async function listPendingQuotaRequestsForTeam(teamId: string) {
  const result = await query(
    `SELECT r.id, r.user_id, r.requested_amount, r.reason, r.status, r.created_at,
            u.email,
            COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) AS name
       FROM apollo_quota_requests r
       JOIN users u ON u.id = r.user_id
      WHERE u.team_id = $1 AND r.status = 'pending'
   ORDER BY r.created_at ASC`,
    [teamId]
  );
  return result.rows;
}

export async function decideQuotaRequest(
  requestId: string,
  reviewerUserId: string,
  teamId: string,
  decision: 'approved' | 'rejected'
) {
  const result = await query(
    `SELECT r.id, r.user_id, r.requested_amount, r.status, u.team_id
       FROM apollo_quota_requests r
       JOIN users u ON u.id = r.user_id
      WHERE r.id = $1`,
    [requestId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Request not found');
  const row = result.rows[0];
  if (row.team_id !== teamId) throw new NotFoundError('Request not found');
  if (row.status !== 'pending') throw new AppError('Request was already reviewed', 400);

  if (decision === 'approved') {
    await approveQuotaBump(row.user_id, Number(row.requested_amount));
  }
  await query(
    `UPDATE apollo_quota_requests
        SET status = $1, reviewed_by = $2, reviewed_at = NOW()
      WHERE id = $3`,
    [decision, reviewerUserId, requestId]
  );
}
