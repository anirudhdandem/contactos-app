import { query, transaction } from '../config/database';
import { addToQueue } from '../config/redis';
import { QUEUES } from '../config/constants';
import { AppError, ForbiddenError, NotFoundError } from '../utils/errors';
import { extractDomain } from '../api-integrations/types';
import { normalizeCompanyName } from '../utils/normalize';

export interface CreateCampaignPayload {
  teamId: string;
  name: string;
  description?: string;
  csvFileUrl: string;
  csvRowCount: number;
  processingMode: 'bulk' | 'custom';
  phoneNumbersEnabled: boolean;
  roleSelections?: Array<{ role: string; requestedCount: number }>;
  companies?: Array<{ companyName: string; companyUrl?: string; segment?: string; requirement?: string }>;
}

function hasCompanyContactsSql(alias: string = 'lc') {
  return `EXISTS (SELECT 1 FROM contacts ct WHERE ct.company_id = ${alias}.company_id)`;
}

export async function createCampaign(payload: CreateCampaignPayload) {
  const {
    teamId,
    name,
    description,
    csvFileUrl,
    csvRowCount,
    processingMode,
    phoneNumbersEnabled,
    roleSelections,
    companies = [],
  } = payload;

  return await transaction(async (client) => {
    const lookupResult = await client.query(
      `INSERT INTO lookups (team_id, name, description, csv_file_url, csv_row_count, processing_mode, phone_numbers_enabled, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending')
       RETURNING *`,
      [teamId, name, description || null, csvFileUrl, csvRowCount, processingMode, phoneNumbersEnabled]
    );
    const lookup = lookupResult.rows[0];

    if (roleSelections && roleSelections.length > 0) {
      for (const sel of roleSelections) {
        await client.query(
          `INSERT INTO lookup_role_selections (lookup_id, role, requested_count) VALUES ($1,$2,$3)`,
          [lookup.id, sel.role, sel.requestedCount]
        );
      }
    }

    const stagedCompanies = companies
      .map((c, index) => ({
        ordinal: index + 1,
        company_name: c.companyName.trim(),
        company_url: c.companyUrl?.trim() || '',
        domain: c.companyUrl ? extractDomain(c.companyUrl) : '',
        normalized_name: normalizeCompanyName(c.companyName),
        segment: c.segment?.trim() || '',
        requested_role: c.requirement?.trim() || '',
      }))
      .filter((c) => c.company_name && c.normalized_name);

    await client.query(
      `CREATE TEMP TABLE tmp_lookup_upload (
         ordinal INT,
         company_name TEXT NOT NULL,
         company_url TEXT,
         domain TEXT,
         normalized_name TEXT NOT NULL,
         segment TEXT,
         requested_role TEXT
       ) ON COMMIT DROP`
    );

    await client.query(
      `INSERT INTO tmp_lookup_upload
        (ordinal, company_name, company_url, domain, normalized_name, segment, requested_role)
       SELECT ordinal, company_name, company_url, domain, normalized_name, segment,
              requested_role
       FROM jsonb_to_recordset($1::jsonb) AS x(
         ordinal INT,
         company_name TEXT,
         company_url TEXT,
         domain TEXT,
         normalized_name TEXT,
         segment TEXT,
         requested_role TEXT
       )`,
      [JSON.stringify(stagedCompanies)]
    );

    await client.query(
      `INSERT INTO companies (name, url, domain, segment, normalized_name)
       SELECT DISTINCT ON (COALESCE(NULLIF(u.domain, ''), u.normalized_name))
         u.company_name,
         NULLIF(u.company_url, ''),
         NULLIF(u.domain, ''),
         NULLIF(u.segment, ''),
         u.normalized_name
       FROM tmp_lookup_upload u
       WHERE NOT EXISTS (
         SELECT 1 FROM companies c
         WHERE (u.domain <> '' AND c.domain = u.domain)
            OR (c.normalized_name = u.normalized_name)
       )
       ORDER BY COALESCE(NULLIF(u.domain, ''), u.normalized_name), u.ordinal`
    );

    await client.query(
      `UPDATE companies c
       SET
         url = COALESCE(NULLIF(u.company_url, ''), c.url),
         domain = COALESCE(NULLIF(u.domain, ''), c.domain),
         segment = COALESCE(NULLIF(u.segment, ''), c.segment),
         normalized_name = COALESCE(NULLIF(u.normalized_name, ''), c.normalized_name),
         updated_at = NOW()
       FROM (
         SELECT DISTINCT ON (COALESCE(NULLIF(domain, ''), normalized_name))
           company_url, domain, segment, normalized_name
         FROM tmp_lookup_upload
         ORDER BY COALESCE(NULLIF(domain, ''), normalized_name), ordinal
       ) u
       WHERE (u.domain <> '' AND c.domain = u.domain)
          OR c.normalized_name = u.normalized_name`
    );

    await client.query(
      `INSERT INTO lookup_companies
         (lookup_id, company_id, requested_role, matched_from_internal)
       SELECT
         $1,
         c.id,
         NULLIF(u.requested_role, ''),
         EXISTS (SELECT 1 FROM contacts ct WHERE ct.company_id = c.id)
       FROM tmp_lookup_upload u
       JOIN LATERAL (
         SELECT id FROM companies c
         WHERE (u.domain <> '' AND c.domain = u.domain)
            OR c.normalized_name = u.normalized_name
         ORDER BY
           CASE WHEN u.domain <> '' AND c.domain = u.domain THEN 0 ELSE 1 END,
           c.updated_at DESC
         LIMIT 1
       ) c ON true
       ON CONFLICT DO NOTHING`,
      [lookup.id]
    );

    await client.query(
      `INSERT INTO queue_jobs (lookup_id, total_companies, status) VALUES ($1,$2,'pending')`,
      [lookup.id, csvRowCount]
    );

    return lookup;
  });
}

export async function getCampaignById(campaignId: string, teamId: string) {
  const result = await query('SELECT * FROM lookups WHERE id = $1', [campaignId]);
  if (result.rows.length === 0) throw new NotFoundError('Lookup not found');
  const lookup = result.rows[0];
  if (lookup.team_id !== teamId) throw new ForbiddenError();

  const rolesResult = await query(
    `SELECT role, requested_count, assigned_count
     FROM lookup_role_selections WHERE lookup_id = $1`,
    [campaignId]
  );

  // Per-lookup: how many of the targeted companies already had contacts in
  // the internal DB at lookup-creation time (saved as matched_from_internal),
  // and how many companies have contacts NOW.
  const matchSummary = await query(
    `SELECT
       COUNT(*)::int AS total_companies,
       COUNT(*) FILTER (WHERE matched_from_internal)::int AS matched_at_creation,
       COUNT(*) FILTER (WHERE ${hasCompanyContactsSql('lc')})::int AS with_contacts_now
     FROM lookup_companies lc WHERE lookup_id = $1`,
    [campaignId]
  );

  const sourceResult = await query(
    `SELECT ct.source_api, COUNT(*) AS count
     FROM contacts ct
     JOIN lookup_companies lc ON lc.company_id = ct.company_id
     WHERE lc.lookup_id = $1
     GROUP BY ct.source_api`,
    [campaignId]
  );

  return {
    ...lookup,
    roleSelections: rolesResult.rows,
    sourceBreakdown: sourceResult.rows.reduce<Record<string, number>>((acc, row: any) => {
      acc[row.source_api] = parseInt(row.count, 10);
      return acc;
    }, {}),
    matchSummary: matchSummary.rows[0],
  };
}

export async function getTeamCampaigns(
  teamId: string,
  opts: { limit?: number; offset?: number; status?: string } = {}
) {
  const { limit = 50, offset = 0, status } = opts;
  let sql = 'SELECT * FROM lookups WHERE team_id = $1';
  const params: any[] = [teamId];
  if (status) {
    sql += ` AND status = $${params.length + 1}`;
    params.push(status);
  }
  sql += ` ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(limit, offset);
  const result = await query(sql, params);
  return result.rows;
}

export async function startCampaignProcessing(
  campaignId: string,
  teamId: string,
  opts: { force?: boolean } = {}
): Promise<{ enqueued: number; skipped: number }> {
  const lookup = await getCampaignById(campaignId, teamId);

  if (lookup.status !== 'pending') {
    throw new AppError(`Lookup status must be 'pending', got '${lookup.status}'`, 400);
  }

  // Only enrich companies that don't already have contacts in the global DB.
  // Caller can override with force=true to re-enrich everything.
  const targetSql = opts.force
    ? `SELECT DISTINCT ON (c.id) c.* FROM companies c
       JOIN lookup_companies lc ON lc.company_id = c.id
       WHERE lc.lookup_id = $1`
    : `SELECT DISTINCT ON (c.id) c.* FROM companies c
       JOIN lookup_companies lc ON lc.company_id = c.id
       WHERE lc.lookup_id = $1
         AND NOT (${hasCompanyContactsSql('lc')})`;
  const targets = await query(targetSql, [campaignId]);

  const companies = targets.rows.map((r: any) => ({
    companyName: r.name,
    companyUrl: r.url || r.domain || '',
    segment: r.segment,
  }));
  const skipped = lookup.csv_row_count - companies.length;

  if (companies.length === 0) {
    await query(
      `UPDATE lookups SET status = 'complete', completed_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [campaignId]
    );
    await query(
      `UPDATE queue_jobs SET status = 'complete', processed_companies = 0, completed_at = NOW()
       WHERE lookup_id = $1`,
      [campaignId]
    );
    return { enqueued: 0, skipped };
  }

  await addToQueue(QUEUES.LEAD_ENRICHMENT, {
    campaignId,
    teamId,
    companies,
    phoneNumbersEnabled: lookup.phone_numbers_enabled,
    processingMode: lookup.processing_mode,
    roleSelections: lookup.roleSelections || [],
  });

  await query(
    `UPDATE lookups SET status = 'processing', updated_at = NOW() WHERE id = $1`,
    [campaignId]
  );
  await query(
    `UPDATE queue_jobs SET status = 'queued', total_companies = $1
     WHERE lookup_id = $2 AND status = 'pending'`,
    [companies.length, campaignId]
  );

  return { enqueued: companies.length, skipped };
}

export async function getCampaignProgress(campaignId: string, teamId: string) {
  const lookup = await getCampaignById(campaignId, teamId);

  const result = await query(
    `SELECT * FROM queue_jobs WHERE lookup_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [campaignId]
  );

  if (result.rows.length === 0) return null;
  const job = result.rows[0];

  return {
    campaignId,
    campaignStatus: lookup.status,
    jobId: job.id,
    status: job.status,
    total: job.total_companies,
    processed: job.processed_companies,
    failed: job.failed_companies,
    percentage: job.total_companies
      ? Math.round((job.processed_companies / job.total_companies) * 100)
      : 0,
    startedAt: job.started_at,
    completedAt: job.completed_at,
    errorMessage: job.error_message,
  };
}

export async function updateQueueJobProgress(
  campaignId: string,
  processed: number,
  failed: number = 0,
  status: 'queued' | 'processing' | 'complete' | 'failed' = 'processing'
): Promise<void> {
  const timestampUpdate =
    status === 'processing'
      ? 'started_at = COALESCE(started_at, NOW())'
      : 'completed_at = NOW()';

  await query(
    `UPDATE queue_jobs
     SET processed_companies = $1, failed_companies = $2, status = $3, ${timestampUpdate}
     WHERE lookup_id = $4 AND status != 'complete'`,
    [processed, failed, status, campaignId]
  );
}

export async function updateCampaignStatus(
  campaignId: string,
  status: 'pending' | 'processing' | 'complete' | 'error'
): Promise<void> {
  if (status === 'complete') {
    await query(
      `UPDATE lookups SET status = $1, completed_at = NOW(), updated_at = NOW() WHERE id = $2`,
      [status, campaignId]
    );
  } else {
    await query(`UPDATE lookups SET status = $1, updated_at = NOW() WHERE id = $2`, [
      status,
      campaignId,
    ]);
  }
}

export async function deleteCampaign(campaignId: string, teamId: string): Promise<void> {
  const lookup = await getCampaignById(campaignId, teamId);
  if (lookup.team_id !== teamId) throw new ForbiddenError();
  await query('DELETE FROM lookups WHERE id = $1', [campaignId]);
}

/** Return all companies (with contact counts) targeted by a given lookup. */
export async function getLookupCompanies(campaignId: string, teamId: string) {
  await getCampaignById(campaignId, teamId); // authorization
  const result = await query(
    `SELECT c.*, lc.matched_from_internal, lc.requested_role,
            COALESCE(contact_stats.contact_count, 0) AS contact_count,
            COALESCE(contact_stats.contacts, '[]'::jsonb) AS contacts
     FROM companies c
     JOIN lookup_companies lc ON lc.company_id = c.id
     LEFT JOIN LATERAL (
       SELECT
         COUNT(*)::int AS contact_count,
         jsonb_agg(
           jsonb_build_object(
             'id', ct.id,
             'company_id', ct.company_id,
             'name', ct.name,
             'title', ct.title,
             'email', ct.email,
             'phone', ct.phone,
             'linkedin_url', ct.linkedin_url,
             'source_api', ct.source_api,
             'confidence_score', ct.confidence_score,
             'enrichment_data', ct.enrichment_data,
             'added_by_team_id', ct.added_by_team_id,
             'created_at', ct.created_at,
             'updated_at', ct.updated_at
           )
           ORDER BY ct.created_at DESC
         ) AS contacts
       FROM contacts ct
       WHERE ct.company_id = c.id
     ) contact_stats ON true
     WHERE lc.lookup_id = $1
     ORDER BY contact_count DESC, c.name ASC`,
    [campaignId]
  );
  return result.rows;
}
