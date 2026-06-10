import { query, transaction } from '../config/database';
import { addToQueue } from '../config/redis';
import { QUEUES } from '../config/constants';
import { AppError, ForbiddenError, NotFoundError } from '../utils/errors';
import { extractDomain } from '../api-integrations/types';
import { normalizeCompanyName } from '../utils/normalize';

export interface CreateCampaignPayload {
  teamId: string;
  userId: string;
  name: string;
  description?: string;
  csvFileUrl: string;
  csvRowCount: number;
  processingMode: 'bulk' | 'custom';
  phoneNumbersEnabled: boolean;
  roleSelections?: Array<{ role: string; requestedCount: number }>;
  companies?: Array<{ companyName: string; companyUrl?: string; segment?: string; requirement?: string }>;
  /** Original CSV column headers for round-trip export. */
  originalCsvHeaders?: string[];
  /** Original CSV rows (one per company, raw key-value objects) for round-trip export. */
  originalCsvData?: Record<string, string>[];
}

function hasCompanyContactsSql(alias: string = 'lc') {
  return `EXISTS (SELECT 1 FROM contacts ct WHERE ct.company_id = ${alias}.company_id)`;
}

export async function createCampaign(payload: CreateCampaignPayload) {
  const {
    teamId,
    userId,
    name,
    description,
    csvFileUrl,
    csvRowCount,
    processingMode,
    phoneNumbersEnabled,
    roleSelections,
    companies = [],
    originalCsvHeaders,
    originalCsvData,
  } = payload;

  return await transaction(async (client) => {
    const lookupResult = await client.query(
      `INSERT INTO lookups (team_id, created_by, name, description, csv_file_url, csv_row_count, processing_mode, phone_numbers_enabled, status, original_csv_headers, original_csv_data)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10)
       RETURNING *`,
      [teamId, userId, name, description || null, csvFileUrl, csvRowCount, processingMode, phoneNumbersEnabled, JSON.stringify(originalCsvHeaders || null), JSON.stringify(originalCsvData || null)]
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

export async function getCampaignById(
  campaignId: string,
  teamId: string,
  userId?: string,
  role?: string
) {
  const result = await query('SELECT * FROM lookups WHERE id = $1', [campaignId]);
  if (result.rows.length === 0) throw new NotFoundError('Lookup not found');
  const lookup = result.rows[0];
  if (lookup.team_id !== teamId) throw new ForbiddenError();
  
  if (role && role !== 'admin') {
    if (lookup.created_by !== userId) {
      throw new ForbiddenError('You do not have permission to access this lookup');
    }
  }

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
    roleSelections: rolesResult.rows.map((r: any) => ({
      role: r.role,
      requestedCount: parseInt(r.requested_count, 10),
      assignedCount: parseInt(r.assigned_count, 10),
    })),
    sourceBreakdown: sourceResult.rows.reduce<Record<string, number>>((acc, row: any) => {
      acc[row.source_api] = parseInt(row.count, 10);
      return acc;
    }, {}),
    matchSummary: matchSummary.rows[0],
  };
}

export async function getTeamCampaigns(
  teamId: string,
  opts: {
    limit?: number;
    offset?: number;
    status?: string;
    userId?: string;
    role?: string;
    /**
     * Admin-only: restrict the listing to lookups created by this user.
     * Non-admins are already restricted to their own lookups below regardless
     * of this field; for them this option is silently ignored.
     */
    creatorUserId?: string;
  } = {}
) {
  const { limit = 50, offset = 0, status, userId, role, creatorUserId } = opts;
  let sql = `SELECT l.*,
                    u.first_name, u.last_name,
                    CONCAT(u.first_name, ' ', u.last_name) AS creator_name,
                    u.email AS creator_email
             FROM lookups l
             LEFT JOIN users u ON u.id = l.created_by
             WHERE l.team_id = $1`;
  const params: any[] = [teamId];

  if (role !== 'admin' && userId) {
    sql += ` AND l.created_by = $${params.length + 1}`;
    params.push(userId);
  } else if (role === 'admin' && creatorUserId) {
    sql += ` AND l.created_by = $${params.length + 1}`;
    params.push(creatorUserId);
  }

  if (status) {
    sql += ` AND l.status = $${params.length + 1}`;
    params.push(status);
  }
  sql += ` ORDER BY l.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(limit, offset);
  const result = await query(sql, params);
  return result.rows;
}

/**
 * Admin-only: list every team member that has created at least one lookup.
 * Used by the lookups page's "Created by" filter dropdown so the admin can
 * jump to one user's view. Returns lightweight {id, email, name} rows.
 */
export async function listLookupCreators(teamId: string) {
  const result = await query(
    `SELECT DISTINCT u.id, u.email, u.first_name, u.last_name,
            COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.email) AS name
       FROM users u
       JOIN lookups l ON l.created_by = u.id
      WHERE u.team_id = $1
      ORDER BY name ASC`,
    [teamId]
  );
  return result.rows.map((r: any) => ({
    id: r.id,
    email: r.email,
    name: r.name,
  }));
}

export async function startCampaignProcessing(
  campaignId: string,
  teamId: string,
  userId?: string,
  role?: string
): Promise<{ enqueued: number; skipped: number }> {
  const lookup = await getCampaignById(campaignId, teamId, userId, role);

  if (lookup.status !== 'pending') {
    throw new AppError(`Lookup status must be 'pending', got '${lookup.status}'`, 400);
  }

  // We always fetch all companies and let the worker compute the role gap.
  const targetSql = `SELECT DISTINCT ON (c.id) c.* FROM companies c
       JOIN lookup_companies lc ON lc.company_id = c.id
       WHERE lc.lookup_id = $1`;
  const targets = await query(targetSql, [campaignId]);

  const companies = targets.rows.map((r: any) => ({
    id: r.id,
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

/**
 * Re-enqueue companies for enrichment without requiring 'pending' status.
 * Used by the "Find remaining" / "Extract remaining" buttons after a lookup
 * has already completed. If companyIds is provided, only those companies are
 * re-enqueued; otherwise all companies in the lookup are re-enqueued and the
 * worker's gap logic decides what (if anything) to fetch per company.
 */
export async function requeueLookupEnrichment(
  campaignId: string,
  teamId: string,
  userId?: string,
  role?: string,
  opts: { companyIds?: string[]; overrideRoles?: string[] } = {}
): Promise<{ enqueued: number }> {
  const lookup = await getCampaignById(campaignId, teamId, userId, role);

  let sql = `SELECT DISTINCT ON (c.id) c.* FROM companies c
             JOIN lookup_companies lc ON lc.company_id = c.id
             WHERE lc.lookup_id = $1`;
  const params: any[] = [campaignId];
  if (opts.companyIds && opts.companyIds.length > 0) {
    sql += ` AND c.id = ANY($2)`;
    params.push(opts.companyIds);
  }
  const targets = await query(sql, params);

  const companies = targets.rows.map((r: any) => ({
    id: r.id,
    companyName: r.name,
    companyUrl: r.url || r.domain || '',
    segment: r.segment,
  }));

  if (companies.length === 0) {
    return { enqueued: 0 };
  }

  // When the caller passes overrideRoles (e.g. user clicked an "available
  // role" chip), enrich for those titles instead of the lookup-level
  // role selections.
  const effectiveRoleSelections =
    opts.overrideRoles && opts.overrideRoles.length > 0
      ? opts.overrideRoles.map((r) => ({ role: r, requestedCount: 1 }))
      : lookup.roleSelections || [];

  await addToQueue(QUEUES.LEAD_ENRICHMENT, {
    campaignId,
    teamId,
    companies,
    phoneNumbersEnabled: lookup.phone_numbers_enabled,
    processingMode: lookup.processing_mode,
    roleSelections: effectiveRoleSelections,
  });

  // Reset progress so the UI reflects this re-run.
  await query(
    `UPDATE lookups SET status = 'processing', completed_at = NULL, updated_at = NOW() WHERE id = $1`,
    [campaignId]
  );
  await query(
    `UPDATE queue_jobs
     SET status = 'queued', total_companies = $1, processed_companies = 0, failed_companies = 0,
         started_at = NULL, completed_at = NULL, error_message = NULL
     WHERE lookup_id = $2`,
    [companies.length, campaignId]
  );

  return { enqueued: companies.length };
}

export async function getCampaignProgress(campaignId: string, teamId: string, userId?: string, role?: string) {
  const lookup = await getCampaignById(campaignId, teamId, userId, role);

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

export async function deleteCampaign(campaignId: string, teamId: string, userId?: string, role?: string): Promise<void> {
  const lookup = await getCampaignById(campaignId, teamId, userId, role);
  if (lookup.team_id !== teamId) throw new ForbiddenError();

  await transaction(async (client) => {
    // Collect company IDs linked to this lookup BEFORE deleting
    const linkedCompanies = await client.query(
      'SELECT company_id FROM lookup_companies WHERE lookup_id = $1',
      [campaignId]
    );
    const companyIds = linkedCompanies.rows.map((r: any) => r.company_id);

    // Delete the lookup (cascades to lookup_companies, queue_jobs, lookup_role_selections)
    await client.query('DELETE FROM lookups WHERE id = $1', [campaignId]);

    // Delete orphaned companies — companies that are no longer referenced
    // by ANY other lookup and were only created through this lookup
    if (companyIds.length > 0) {
      await client.query(
        `DELETE FROM companies
         WHERE id = ANY($1)
           AND NOT EXISTS (
             SELECT 1 FROM lookup_companies lc WHERE lc.company_id = companies.id
           )`,
        [companyIds]
      );
    }
  });
}

/** Return all companies (with contact counts) targeted by a given lookup. */
export async function getLookupCompanies(campaignId: string, teamId: string, userId?: string, role?: string) {
  await getCampaignById(campaignId, teamId, userId, role); // authorization
  const result = await query(
    `SELECT c.*, lc.matched_from_internal, lc.requested_role,
            lc.discovered_titles,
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
