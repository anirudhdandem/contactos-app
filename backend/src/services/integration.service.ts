import { query } from '../config/database';
import { encryptData, decryptData } from '../utils/crypto';
import { SUPPORTED_SERVICES, SupportedService } from '../config/constants';
import { AppError, NotFoundError } from '../utils/errors';
import { probeUsage, UsageInfo } from '../api-integrations/usage';
import { logger } from '../utils/logger';

export interface CredentialSlot {
  id: string;
  serviceName: string;
  accountEmail: string;
  isActive: boolean;
  priority: number;
  exhaustedAt: string | null;
  rateLimitRemaining: number | null;
  rateLimitReset: string | null;
  lastUsed: string | null;
  creditsUsed: number | null;
  creditsRemaining: number | null;
  creditsLimit: number | null;
  planName: string | null;
  usageRefreshedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DecryptedCredential extends CredentialSlot {
  apiKey: string;
}

function rowToSlot(row: any): CredentialSlot {
  return {
    id: row.id,
    serviceName: row.service_name,
    accountEmail: row.account_email,
    isActive: row.is_active,
    priority: row.priority,
    exhaustedAt: row.exhausted_at,
    rateLimitRemaining: row.rate_limit_remaining,
    rateLimitReset: row.rate_limit_reset,
    lastUsed: row.last_used,
    creditsUsed: row.credits_used,
    creditsRemaining: row.credits_remaining,
    creditsLimit: row.credits_limit,
    planName: row.plan_name,
    usageRefreshedAt: row.usage_refreshed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function persistUsageById(credentialId: string, usage: UsageInfo) {
  await query(
    `UPDATE api_credentials
     SET credits_used = $1,
         credits_remaining = $2,
         credits_limit = $3,
         plan_name = $4,
         usage_refreshed_at = NOW(),
         updated_at = NOW()
     WHERE id = $5`,
    [
      usage.creditsUsed ?? null,
      usage.creditsRemaining ?? null,
      usage.creditsLimit ?? null,
      usage.planName ?? null,
      credentialId,
    ]
  );
}

export async function listIntegrations(teamId: string): Promise<CredentialSlot[]> {
  const result = await query(
    `SELECT id, service_name, account_email, is_active, priority, exhausted_at,
            rate_limit_remaining, rate_limit_reset, last_used,
            credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
            created_at, updated_at
     FROM api_credentials
     WHERE team_id = $1
     ORDER BY service_name, priority, created_at`,
    [teamId]
  );
  return result.rows.map(rowToSlot);
}

export async function addIntegrationKey(
  teamId: string,
  service: string,
  accountEmail: string,
  apiKey: string
): Promise<CredentialSlot> {
  if (!SUPPORTED_SERVICES.includes(service as SupportedService)) {
    throw new AppError(`Unsupported service: ${service}`, 400);
  }
  if (!apiKey || apiKey.length < 4) {
    throw new AppError('API key is required', 400);
  }
  const normalizedEmail = accountEmail.trim().toLowerCase();
  if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    throw new AppError('A valid account email is required', 400);
  }

  // Validate with the provider before storing.
  const probe = await probeUsage(service, apiKey);
  if (!probe.ok) {
    throw new AppError(probe.reason || 'API key rejected by provider', 400);
  }

  const encrypted = encryptData(apiKey);

  // New keys append at the end of the priority list within their service.
  const maxRow = await query(
    `SELECT COALESCE(MAX(priority), -1) + 1 AS next_priority
     FROM api_credentials WHERE team_id = $1 AND service_name = $2`,
    [teamId, service]
  );
  const nextPriority = Number(maxRow.rows[0]?.next_priority ?? 0);

  const result = await query(
    `INSERT INTO api_credentials
       (team_id, service_name, account_email, encrypted_api_key, is_active, priority)
     VALUES ($1, $2, $3, $4, true, $5)
     ON CONFLICT (team_id, service_name, account_email)
     DO UPDATE SET encrypted_api_key = EXCLUDED.encrypted_api_key,
                   is_active = true,
                   exhausted_at = NULL,
                   updated_at = NOW()
     RETURNING id`,
    [teamId, service, normalizedEmail, encrypted, nextPriority]
  );
  const credentialId = result.rows[0].id;

  await persistUsageById(credentialId, probe.usage);

  const refreshed = await query(
    `SELECT id, service_name, account_email, is_active, priority, exhausted_at,
            rate_limit_remaining, rate_limit_reset, last_used,
            credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
            created_at, updated_at
     FROM api_credentials WHERE id = $1`,
    [credentialId]
  );
  return rowToSlot(refreshed.rows[0]);
}

export async function disconnectIntegrationById(teamId: string, credentialId: string) {
  const result = await query(
    `DELETE FROM api_credentials WHERE id = $1 AND team_id = $2 RETURNING id`,
    [credentialId, teamId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Credential not found');
}

export async function toggleIntegrationActiveById(
  teamId: string,
  credentialId: string,
  isActive: boolean
): Promise<CredentialSlot> {
  const result = await query(
    `UPDATE api_credentials SET is_active = $1, updated_at = NOW()
     WHERE id = $2 AND team_id = $3
     RETURNING id, service_name, account_email, is_active, priority, exhausted_at,
               rate_limit_remaining, rate_limit_reset, last_used,
               credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
               created_at, updated_at`,
    [isActive, credentialId, teamId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Credential not found');
  return rowToSlot(result.rows[0]);
}

export async function refreshIntegrationUsageById(
  teamId: string,
  credentialId: string
): Promise<CredentialSlot> {
  const result = await query(
    `SELECT id, service_name, encrypted_api_key
     FROM api_credentials WHERE id = $1 AND team_id = $2`,
    [credentialId, teamId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Credential not found');

  const row = result.rows[0];
  let apiKey: string;
  try {
    apiKey = decryptData(row.encrypted_api_key);
  } catch (err) {
    logger.warn({ err, service: row.service_name }, 'failed to decrypt API key for usage refresh');
    throw new AppError('Stored API key could not be read. Re-add this key.', 400);
  }

  const probe = await probeUsage(row.service_name, apiKey);
  if (!probe.ok) {
    throw new AppError(probe.reason || 'Provider rejected the stored API key', 400);
  }

  await persistUsageById(credentialId, probe.usage);

  // Clear exhausted_at if the provider says we have credits again.
  if ((probe.usage.creditsRemaining ?? 1) > 0) {
    await query(
      `UPDATE api_credentials SET exhausted_at = NULL WHERE id = $1`,
      [credentialId]
    );
  }

  const refreshed = await query(
    `SELECT id, service_name, account_email, is_active, priority, exhausted_at,
            rate_limit_remaining, rate_limit_reset, last_used,
            credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
            created_at, updated_at
     FROM api_credentials WHERE id = $1`,
    [credentialId]
  );
  return rowToSlot(refreshed.rows[0]);
}

/**
 * Used by the waterfall: return all usable credentials for a (team, service)
 * pair, ordered by priority. Excludes inactive rows and rows previously marked
 * exhausted, and pre-skips rows whose last probed credits_remaining is 0.
 */
export async function getUsableCredentials(
  teamId: string,
  service: string
): Promise<DecryptedCredential[]> {
  const result = await query(
    `SELECT id, service_name, account_email, encrypted_api_key, is_active, priority,
            exhausted_at, rate_limit_remaining, rate_limit_reset, last_used,
            credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
            created_at, updated_at
     FROM api_credentials
     WHERE team_id = $1
       AND service_name = $2
       AND is_active = true
       AND exhausted_at IS NULL
       AND (credits_remaining IS NULL OR credits_remaining > 0)
     ORDER BY priority, created_at`,
    [teamId, service]
  );
  const rows: DecryptedCredential[] = [];
  for (const row of result.rows) {
    try {
      rows.push({ ...rowToSlot(row), apiKey: decryptData(row.encrypted_api_key) });
    } catch (err) {
      logger.warn(
        { err, service: row.service_name, credentialId: row.id },
        'failed to decrypt API key; skipping'
      );
    }
  }
  return rows;
}

/**
 * Called by the waterfall when a provider call fails with a credit-exhausted
 * signal. Sets exhausted_at so this row is skipped on subsequent enrichments.
 */
export async function markCredentialExhausted(credentialId: string): Promise<void> {
  await query(
    `UPDATE api_credentials
     SET exhausted_at = NOW(),
         credits_remaining = 0,
         updated_at = NOW()
     WHERE id = $1`,
    [credentialId]
  );
}
