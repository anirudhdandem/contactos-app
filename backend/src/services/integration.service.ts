import { query } from '../config/database';
import { encryptData, decryptData } from '../utils/crypto';
import { SUPPORTED_SERVICES, SupportedService } from '../config/constants';
import { AppError, NotFoundError } from '../utils/errors';
import { probeUsage, UsageInfo } from '../api-integrations/usage';
import { logger } from '../utils/logger';

function rowToIntegration(row: any) {
  return {
    id: row.id,
    serviceName: row.service_name,
    isActive: row.is_active,
    isConnected: true,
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

async function persistUsage(teamId: string, service: string, usage: UsageInfo) {
  await query(
    `UPDATE api_credentials
     SET credits_used = $1,
         credits_remaining = $2,
         credits_limit = $3,
         plan_name = $4,
         usage_refreshed_at = NOW(),
         updated_at = NOW()
     WHERE team_id = $5 AND service_name = $6`,
    [
      usage.creditsUsed ?? null,
      usage.creditsRemaining ?? null,
      usage.creditsLimit ?? null,
      usage.planName ?? null,
      teamId,
      service,
    ]
  );
}

export async function listIntegrations(teamId: string) {
  const result = await query(
    `SELECT id, service_name, is_active, rate_limit_remaining, rate_limit_reset, last_used,
            credits_used, credits_remaining, credits_limit, plan_name, usage_refreshed_at,
            created_at, updated_at
     FROM api_credentials WHERE team_id = $1`,
    [teamId]
  );
  return result.rows.map(rowToIntegration);
}

export async function connectIntegration(teamId: string, service: string, apiKey: string) {
  if (!SUPPORTED_SERVICES.includes(service as SupportedService)) {
    throw new AppError(`Unsupported service: ${service}`, 400);
  }
  if (!apiKey || apiKey.length < 4) {
    throw new AppError('API key is required', 400);
  }

  // Validate the key with the provider before storing it.
  const probe = await probeUsage(service, apiKey);
  if (!probe.ok) {
    throw new AppError(probe.reason || 'API key rejected by provider', 400);
  }

  const encrypted = encryptData(apiKey);
  const result = await query(
    `INSERT INTO api_credentials (team_id, service_name, encrypted_api_key, is_active)
     VALUES ($1,$2,$3,true)
     ON CONFLICT (team_id, service_name)
     DO UPDATE SET encrypted_api_key = EXCLUDED.encrypted_api_key, is_active = true, updated_at = NOW()
     RETURNING *`,
    [teamId, service, encrypted]
  );

  await persistUsage(teamId, service, probe.usage);

  const refreshed = await query(
    `SELECT * FROM api_credentials WHERE team_id = $1 AND service_name = $2`,
    [teamId, service]
  );
  return rowToIntegration(refreshed.rows[0]);
}

export async function disconnectIntegration(teamId: string, service: string) {
  const result = await query(
    `DELETE FROM api_credentials WHERE team_id = $1 AND service_name = $2 RETURNING id`,
    [teamId, service]
  );
  if (result.rows.length === 0) throw new NotFoundError(`No connection for ${service}`);
}

export async function toggleIntegrationActive(teamId: string, service: string, isActive: boolean) {
  const result = await query(
    `UPDATE api_credentials SET is_active = $1, updated_at = NOW()
     WHERE team_id = $2 AND service_name = $3 RETURNING *`,
    [isActive, teamId, service]
  );
  if (result.rows.length === 0) throw new NotFoundError(`No connection for ${service}`);
  return rowToIntegration(result.rows[0]);
}

export async function refreshIntegrationUsage(teamId: string, service: string) {
  const result = await query(
    `SELECT * FROM api_credentials WHERE team_id = $1 AND service_name = $2`,
    [teamId, service]
  );
  if (result.rows.length === 0) throw new NotFoundError(`No connection for ${service}`);

  const row = result.rows[0];
  let apiKey: string;
  try {
    apiKey = decryptData(row.encrypted_api_key);
  } catch (err) {
    logger.warn({ err, service }, 'failed to decrypt API key for usage refresh');
    throw new AppError('Stored API key could not be read. Reconnect this integration.', 400);
  }

  const probe = await probeUsage(service, apiKey);
  if (!probe.ok) {
    throw new AppError(probe.reason || 'Provider rejected the stored API key', 400);
  }

  await persistUsage(teamId, service, probe.usage);

  const refreshed = await query(
    `SELECT * FROM api_credentials WHERE team_id = $1 AND service_name = $2`,
    [teamId, service]
  );
  return rowToIntegration(refreshed.rows[0]);
}
