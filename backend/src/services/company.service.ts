import { query, transaction } from '../config/database';
import { extractDomain } from '../api-integrations/types';
import { NotFoundError, ForbiddenError } from '../utils/errors';
import { normalizeCompanyName, normalizeTitle } from '../utils/normalize';
import type { ParsedCompanyWithContact } from './csv.service';

export interface CompanyRow {
  id: string;
  name: string;
  url: string | null;
  domain: string | null;
  segment: string | null;
  industry: string | null;
  metadata: any;
  created_at: string;
  updated_at: string;
  normalized_name?: string | null;
}

export interface ContactRow {
  id: string;
  company_id: string;
  name: string | null;
  title: string | null;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  source_api: string;
  confidence_score: number | null;
  enrichment_data: any;
  added_by_team_id: string | null;
  created_at: string;
  updated_at: string;
  normalized_title?: string | null;
}

/**
 * Upsert a single company by domain. Returns the row's id.
 * If a row already exists, any non-null fields in `patch` overwrite blanks
 * on the existing record (we never destroy good data).
 */
/**
 * Source-strength ranking. When upserting a company, we never overwrite a
 * stronger source with a weaker one — so a CSV-provided domain wins over a
 * later DDG resolution, and a manually-corrected domain wins over everything.
 */
export type DomainSource =
  | 'csv'
  | 'manual'
  | 'apollo_backfill'
  | 'pending_user_action';

const SOURCE_STRENGTH: Record<DomainSource, number> = {
  manual: 100,
  csv: 80,
  apollo_backfill: 60,
  pending_user_action: 0,
};

export async function upsertCompany(
  client: { query: typeof query },
  patch: {
    name: string;
    url?: string;
    segment?: string;
    industry?: string;
    metadata?: any;
    domainSource?: DomainSource;
  }
): Promise<{ id: string; created: boolean }> {
  const domain = patch.url ? extractDomain(patch.url) || null : null;
  const normalizedName = normalizeCompanyName(patch.name);
  const incomingSource = patch.domainSource || null;
  const incomingStrength = incomingSource ? SOURCE_STRENGTH[incomingSource] : 0;

  if (domain) {
    const existing = await client.query<CompanyRow & { domain_source: string | null }>(
      `SELECT * FROM companies WHERE domain = $1 LIMIT 1`,
      [domain]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const existingStrength = row.domain_source
        ? SOURCE_STRENGTH[row.domain_source as DomainSource] ?? 0
        : 0;
      // Only adopt the new source if it's at least as strong as the existing one.
      const newSource = incomingStrength >= existingStrength ? incomingSource : null;
      await client.query(
        `UPDATE companies SET
           name = COALESCE(NULLIF($1,''), name),
           url = COALESCE(NULLIF($2,''), url),
           segment = COALESCE(NULLIF($3,''), segment),
           industry = COALESCE(NULLIF($4,''), industry),
           normalized_name = COALESCE(NULLIF($5,''), normalized_name),
           domain_source = COALESCE($6, domain_source),
           updated_at = NOW()
         WHERE id = $7`,
        [patch.name, patch.url || '', patch.segment || '', patch.industry || '', normalizedName, newSource, row.id]
      );
      return { id: row.id, created: false };
    }
  }

  if (normalizedName) {
    const existing = await client.query<CompanyRow & { domain_source: string | null }>(
      `SELECT * FROM companies WHERE normalized_name = $1 ORDER BY updated_at DESC LIMIT 1`,
      [normalizedName]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      const existingStrength = row.domain_source
        ? SOURCE_STRENGTH[row.domain_source as DomainSource] ?? 0
        : 0;
      const newSource = incomingStrength >= existingStrength ? incomingSource : null;
      await client.query(
        `UPDATE companies SET
           name = COALESCE(NULLIF($1,''), name),
           url = COALESCE(NULLIF($2,''), url),
           domain = COALESCE(NULLIF($3,''), domain),
           segment = COALESCE(NULLIF($4,''), segment),
           industry = COALESCE(NULLIF($5,''), industry),
           domain_source = COALESCE($6, domain_source),
           updated_at = NOW()
         WHERE id = $7`,
        [patch.name, patch.url || '', domain || '', patch.segment || '', patch.industry || '', newSource, row.id]
      );
      return { id: row.id, created: false };
    }
  }

  const inserted = await client.query<CompanyRow>(
    `INSERT INTO companies (name, url, domain, segment, industry, metadata, normalized_name, domain_source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (domain) DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [
      patch.name,
      patch.url || null,
      domain,
      patch.segment || null,
      patch.industry || null,
      patch.metadata || null,
      normalizedName || null,
      incomingSource,
    ]
  );
  return { id: inserted.rows[0].id, created: true };
}

/**
 * Persist a resolved domain onto an existing company row. Never overwrites
 * a url/domain that's already set, never weakens domain_source.
 * Silently ignores unique-violation on `domain` (means another company already
 * owns this domain — deduplication is out of scope for the resolver).
 */
export async function setCompanyDomain(
  companyId: string,
  url: string,
  source: DomainSource
): Promise<void> {
  const domain = extractDomain(url) || null;
  try {
    await query(
      `UPDATE companies SET
         url = COALESCE(NULLIF(url, ''), $1),
         domain = COALESCE(domain, $2),
         domain_source = CASE
           WHEN domain_source IS NULL THEN $3::varchar
           WHEN $4::int >= COALESCE(
             (SELECT CASE domain_source
                WHEN 'manual' THEN 100
                WHEN 'csv' THEN 80
                WHEN 'apollo_backfill' THEN 60
                WHEN 'resolved_google' THEN 40
                WHEN 'resolved_ddg' THEN 30
                WHEN 'needs_review' THEN 0
                ELSE 0
              END), 0)
           THEN $3::varchar
           ELSE domain_source
         END,
         updated_at = NOW()
       WHERE id = $5`,
      [url, domain, source, SOURCE_STRENGTH[source], companyId]
    );
  } catch (err: any) {
    if (err.code === '23505') {
      // unique_violation on domain — another company owns it. Leave this row alone.
      return;
    }
    throw err;
  }
}

/**
 * Mark a company as needing user action — the CSV row had no URL, so the
 * waterfall was skipped. The frontend shows these in a deferred bucket;
 * the user supplies a URL via the on-demand enrich endpoint to proceed.
 */
export async function markCompanyPendingUserAction(companyId: string): Promise<void> {
  await query(
    `UPDATE companies SET
       domain_source = COALESCE(domain_source, 'pending_user_action'),
       updated_at = NOW()
     WHERE id = $1`,
    [companyId]
  );
}

export async function upsertContact(
  client: { query: typeof query },
  companyId: string,
  data: {
    name?: string;
    title?: string;
    email?: string;
    phone?: string;
    linkedinUrl?: string;
    sourceApi?: string;
    confidenceScore?: number;
    enrichmentData?: any;
    teamId?: string;
    lastVerifiedAt?: string;
  }
): Promise<{ id: string; created: boolean }> {
  const normalizedTitle = normalizeTitle(data.title);

  // Dedup on (company_id, lower(email)) OR (company_id, lower(linkedinUrl))
  let existingQuery = '';
  let existingParams: any[] = [companyId];
  if (data.email && data.linkedinUrl) {
    existingQuery = `SELECT * FROM contacts WHERE company_id = $1 AND (lower(email) = lower($2) OR lower(linkedin_url) = lower($3)) LIMIT 1`;
    existingParams.push(data.email, data.linkedinUrl);
  } else if (data.email) {
    existingQuery = `SELECT * FROM contacts WHERE company_id = $1 AND lower(email) = lower($2) LIMIT 1`;
    existingParams.push(data.email);
  } else if (data.linkedinUrl) {
    existingQuery = `SELECT * FROM contacts WHERE company_id = $1 AND lower(linkedin_url) = lower($2) LIMIT 1`;
    existingParams.push(data.linkedinUrl);
  }

  if (existingQuery) {
    const existing = await client.query<ContactRow>(existingQuery, existingParams);
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      await client.query(
        `UPDATE contacts SET
           name = COALESCE(NULLIF($1,''), name),
           title = COALESCE(NULLIF($2,''), title),
           phone = COALESCE(NULLIF($3,''), phone),
           linkedin_url = COALESCE(NULLIF($4,''), linkedin_url),
           normalized_title = COALESCE(NULLIF($5,''), normalized_title),
           confidence_score = COALESCE($6, confidence_score),
           enrichment_data = COALESCE($7, enrichment_data),
           last_verified_at = COALESCE($8, last_verified_at),
           updated_at = NOW()
         WHERE id = $9`,
        [
          data.name || '',
          data.title || '',
          data.phone || '',
          data.linkedinUrl || '',
          normalizedTitle,
          data.confidenceScore ?? null,
          data.enrichmentData ?? null,
          data.lastVerifiedAt ?? null,
          row.id,
        ]
      );
      return { id: row.id, created: false };
    }
  }

  const inserted = await client.query<ContactRow>(
    `INSERT INTO contacts
       (company_id, name, title, email, phone, linkedin_url, source_api,
        confidence_score, enrichment_data, added_by_team_id, normalized_title, last_verified_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      companyId,
      data.name || null,
      data.title || null,
      data.email || null,
      data.phone || null,
      data.linkedinUrl || null,
      data.sourceApi || 'manual',
      data.confidenceScore ?? null,
      data.enrichmentData ?? null,
      data.teamId || null,
      normalizedTitle || null,
      data.lastVerifiedAt || null,
    ]
  );
  return { id: inserted.rows[0].id, created: true };
}

/** Bulk import a CSV worth of companies+contacts (used by internal DB upload). */
export interface BulkImportResult {
  companiesCreated: number;
  companiesUpdated: number;
  contactsCreated: number;
  contactsUpdated: number;
  skipped: number;
}

export async function bulkImport(
  rows: ParsedCompanyWithContact[],
  teamId: string
): Promise<BulkImportResult> {
  const stats: BulkImportResult = {
    companiesCreated: 0,
    companiesUpdated: 0,
    contactsCreated: 0,
    contactsUpdated: 0,
    skipped: 0,
  };

  const validRows = rows.filter((r) => r.companyName);
  stats.skipped = rows.length - validRows.length;
  if (validRows.length === 0) return stats;

  const stagedData = validRows.map((r, i) => ({
    ordinal: i,
    company_name: r.companyName,
    company_url: r.companyUrl || '',
    domain: r.companyUrl ? extractDomain(r.companyUrl) : '',
    normalized_name: normalizeCompanyName(r.companyName),
    segment: r.segment || '',
    contact_name: r.contactName || '',
    contact_title: r.contactTitle || '',
    normalized_title: normalizeTitle(r.contactTitle) || '',
    contact_email: r.contactEmail || '',
    contact_phone: r.contactPhone || '',
    contact_linkedin_url: r.contactLinkedinUrl || '',
  }));

  await transaction(async (client) => {
    await client.query(
      `CREATE TEMP TABLE tmp_import (
         ordinal INT,
         company_name TEXT, company_url TEXT, domain TEXT, normalized_name TEXT, segment TEXT,
         contact_name TEXT, contact_title TEXT, normalized_title TEXT, contact_email TEXT, contact_phone TEXT, contact_linkedin_url TEXT
       ) ON COMMIT DROP`
    );

    await client.query(
      `INSERT INTO tmp_import
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(
         ordinal INT, company_name TEXT, company_url TEXT, domain TEXT, normalized_name TEXT, segment TEXT,
         contact_name TEXT, contact_title TEXT, normalized_title TEXT, contact_email TEXT, contact_phone TEXT, contact_linkedin_url TEXT
       )`,
      [JSON.stringify(stagedData)]
    );

    // 1. Insert Companies
    const newCompanies = await client.query(
      `WITH inserted AS (
         INSERT INTO companies (name, url, domain, segment, normalized_name)
         SELECT DISTINCT ON (COALESCE(NULLIF(domain, ''), normalized_name))
           company_name, NULLIF(company_url, ''), NULLIF(domain, ''), NULLIF(segment, ''), normalized_name
         FROM tmp_import
         WHERE NOT EXISTS (
           SELECT 1 FROM companies c
           WHERE (tmp_import.domain <> '' AND c.domain = tmp_import.domain)
              OR c.normalized_name = tmp_import.normalized_name
         )
         ORDER BY COALESCE(NULLIF(domain, ''), normalized_name), ordinal
         RETURNING id
       ) SELECT count(*) FROM inserted`
    );
    stats.companiesCreated = parseInt(newCompanies.rows[0].count, 10);

    // 2. Update existing Companies
    const updatedCompanies = await client.query(
      `WITH updated AS (
         UPDATE companies c
         SET
           url = COALESCE(NULLIF(u.company_url, ''), c.url),
           domain = COALESCE(NULLIF(u.domain, ''), c.domain),
           segment = COALESCE(NULLIF(u.segment, ''), c.segment),
           updated_at = NOW()
         FROM (
           SELECT DISTINCT ON (COALESCE(NULLIF(domain, ''), normalized_name))
             company_url, domain, segment, normalized_name
           FROM tmp_import
           ORDER BY COALESCE(NULLIF(domain, ''), normalized_name), ordinal
         ) u
         WHERE (u.domain <> '' AND c.domain = u.domain)
            OR c.normalized_name = u.normalized_name
         RETURNING c.id
       ) SELECT count(*) FROM updated`
    );
    // Since the update touches both newly inserted and existing rows, subtract the new ones for accurate stats
    stats.companiesUpdated = Math.max(0, parseInt(updatedCompanies.rows[0].count, 10) - stats.companiesCreated);

    // Add company_id to the temp table for contacts
    await client.query(`ALTER TABLE tmp_import ADD COLUMN company_id UUID`);
    await client.query(
      `UPDATE tmp_import u
       SET company_id = c.id
       FROM companies c
       WHERE (u.domain <> '' AND c.domain = u.domain)
          OR c.normalized_name = u.normalized_name`
    );

    // Filter rows that have contact info
    await client.query(
      `DELETE FROM tmp_import 
       WHERE contact_name = '' AND contact_email = '' AND contact_phone = '' AND contact_linkedin_url = ''`
    );

    // 3. Insert Contacts
    const newContacts = await client.query(
      `WITH inserted AS (
         INSERT INTO contacts (company_id, name, title, email, phone, linkedin_url, source_api, added_by_team_id, normalized_title)
         SELECT DISTINCT ON (company_id, lower(NULLIF(contact_email, '')))
           company_id, NULLIF(contact_name, ''), NULLIF(contact_title, ''), NULLIF(contact_email, ''),
           NULLIF(contact_phone, ''), NULLIF(contact_linkedin_url, ''), 'internal_upload', $1, NULLIF(normalized_title, '')
         FROM tmp_import
         WHERE company_id IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM contacts ct
             WHERE ct.company_id = tmp_import.company_id
               AND ct.email IS NOT NULL AND tmp_import.contact_email <> ''
               AND lower(ct.email) = lower(tmp_import.contact_email)
           )
         ORDER BY company_id, lower(NULLIF(contact_email, '')), ordinal
         RETURNING id
       ) SELECT count(*) FROM inserted`,
      [teamId]
    );
    stats.contactsCreated = parseInt(newContacts.rows[0].count, 10);

    // 4. Update existing Contacts (deduped by email)
    const updatedContacts = await client.query(
      `WITH updated AS (
         UPDATE contacts ct
         SET
           name = COALESCE(NULLIF(u.contact_name, ''), ct.name),
           title = COALESCE(NULLIF(u.contact_title, ''), ct.title),
           phone = COALESCE(NULLIF(u.contact_phone, ''), ct.phone),
           linkedin_url = COALESCE(NULLIF(u.contact_linkedin_url, ''), ct.linkedin_url),
           normalized_title = COALESCE(NULLIF(u.normalized_title, ''), ct.normalized_title),
           updated_at = NOW()
         FROM (
           SELECT DISTINCT ON (company_id, lower(NULLIF(contact_email, '')))
             company_id, contact_name, contact_title, contact_email, contact_phone, contact_linkedin_url, normalized_title
           FROM tmp_import
           WHERE contact_email <> '' AND company_id IS NOT NULL
           ORDER BY company_id, lower(NULLIF(contact_email, '')), ordinal
         ) u
         WHERE ct.company_id = u.company_id
           AND ct.email IS NOT NULL
           AND lower(ct.email) = lower(u.contact_email)
         RETURNING ct.id
       ) SELECT count(*) FROM updated`
    );
    stats.contactsUpdated = Math.max(0, parseInt(updatedContacts.rows[0].count, 10) - stats.contactsCreated);
  });

  return stats;
}

/** Look up a company by URL/domain. Used for internal-DB matching. */
/**
 * Delete a contact. Only the team that originally added the contact (per
 * `added_by_team_id`) can delete it, so one team can't nuke another team's data.
 */
export async function deleteContact(contactId: string, teamId: string): Promise<void> {
  const result = await query(
    `SELECT id, added_by_team_id FROM contacts WHERE id = $1`,
    [contactId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Contact not found');
  const contact = result.rows[0];
  if (contact.added_by_team_id && contact.added_by_team_id !== teamId) {
    throw new ForbiddenError('You can only delete contacts your team added');
  }
  await query(`DELETE FROM contacts WHERE id = $1`, [contactId]);
}

/** Apollo /people/match with reveal_phone_number=true. Costs 1 credit per successful reveal. */
export async function revealContactPhoneViaApollo(
  contactId: string,
  teamId: string,
  opts: { userId?: string; role?: string } = {}
): Promise<{ phone: string | null; message: string; quota?: { used: number; limit: number; remaining: number } }> {
  // Lazy-imported to avoid a service-layer ↔ integrations circular dep.
  const { apolloRevealPhone } = await import('../api-integrations/apollo');
  const { runWithKeyRotation } = await import('../api-integrations/key-rotation');
  const { getOrInitQuota, reserveOneCredit, refundOneCredit } = await import('./quota.service');

  const existing = await query(
    `SELECT ct.id, ct.name, ct.email, ct.linkedin_url, ct.phone,
            ct.added_by_team_id, ct.company_id,
            c.name AS company_name, c.url AS company_url, c.domain AS company_domain
       FROM contacts ct
       JOIN companies c ON c.id = ct.company_id
      WHERE ct.id = $1`,
    [contactId]
  );
  if (existing.rows.length === 0) throw new NotFoundError('Contact not found');
  const row = existing.rows[0];
  if (row.added_by_team_id && row.added_by_team_id !== teamId) {
    throw new ForbiddenError('You can only edit contacts your team added');
  }
  // Same row-level gate as updateContactPhone: non-admins can only touch
  // contacts whose company they have access to via their own lookups.
  if (opts.role !== 'admin' && opts.userId) {
    const accessible = await query(
      `SELECT 1 FROM lookup_companies lc
         JOIN lookups l ON l.id = lc.lookup_id
        WHERE lc.company_id = $1 AND l.created_by = $2
        LIMIT 1`,
      [row.company_id, opts.userId]
    );
    if (accessible.rows.length === 0) throw new NotFoundError('Contact not found');
  }
  if (row.phone) {
    return { phone: row.phone, message: 'Phone already on file — no Apollo credit spent.' };
  }

  // Per-user quota enforcement. The quota row is keyed on user_id, NOT
  // credential_id, so disconnecting and reconnecting the team's Apollo key
  // does not reset the counter.
  if (!opts.userId) throw new ForbiddenError('User context required');
  // Admins are still bound by their own quota — they're a user too. Skipping
  // them entirely would let the admin clean out the team key without limits.
  const reserved = await reserveOneCredit(opts.userId);
  if (!reserved) {
    const q = await getOrInitQuota(opts.userId);
    return {
      phone: null,
      message: `Quota exhausted (${q.usedCount}/${q.quotaLimit}). Request more credits from your admin.`,
      quota: { used: q.usedCount, limit: q.quotaLimit, remaining: q.remaining },
    };
  }

  const company = {
    companyName: row.company_name,
    companyUrl: row.company_url || (row.company_domain ? `https://${row.company_domain}` : ''),
  };

  // The waterfall's regular log channel is per-campaign; the company page
  // isn't tied to a single campaign so we pass an empty string and rely on
  // the key-rotation's own warn logs.
  let outcome;
  try {
    outcome = await runWithKeyRotation('', teamId, 'apollo', (config) =>
      apolloRevealPhone(
        company,
        {
          name: row.name || undefined,
          email: row.email || undefined,
          linkedinUrl: row.linkedin_url || undefined,
        },
        config
      )
    );
  } catch (err) {
    // Apollo errored — refund the credit so we don't penalise the user for
    // an upstream failure.
    await refundOneCredit(opts.userId);
    throw err;
  }

  if (outcome.ranOutOfKeys || !outcome.result) {
    await refundOneCredit(opts.userId);
    if (outcome.ranOutOfKeys) {
      return { phone: null, message: 'No usable Apollo API key — add one in Integrations.' };
    }
    return { phone: null, message: 'Apollo could not identify this person.' };
  }

  const phone = outcome.result.phone;
  if (!phone) {
    // No phone returned. Treat as "Apollo didn't have one for them" and
    // refund — we don't want to charge the user for an empty hit.
    await refundOneCredit(opts.userId);
    return { phone: null, message: "Apollo doesn't have a phone number for this person." };
  }

  await query(
    `UPDATE contacts SET phone = $1, updated_at = NOW() WHERE id = $2`,
    [phone.trim(), contactId]
  );
  const q = await getOrInitQuota(opts.userId);
  return {
    phone: phone.trim(),
    message: `Phone fetched from Apollo. ${q.remaining} of ${q.quotaLimit} credits left.`,
    quota: { used: q.usedCount, limit: q.quotaLimit, remaining: q.remaining },
  };
}

export async function updateContactPhone(
  contactId: string,
  teamId: string,
  phone: string,
  opts: { userId?: string; role?: string } = {}
): Promise<ContactRow> {
  const trimmed = phone.trim();
  if (!trimmed) throw new ForbiddenError('Phone number is required');

  const existing = await query(
    `SELECT id, company_id, added_by_team_id FROM contacts WHERE id = $1`,
    [contactId]
  );
  if (existing.rows.length === 0) throw new NotFoundError('Contact not found');
  const row = existing.rows[0];
  if (row.added_by_team_id && row.added_by_team_id !== teamId) {
    throw new ForbiddenError('You can only edit contacts your team added');
  }
  // Non-admins can only update phones on contacts inside companies they
  // have access to via their own lookups.
  if (opts.role !== 'admin' && opts.userId) {
    const accessible = await query(
      `SELECT 1 FROM lookup_companies lc
         JOIN lookups l ON l.id = lc.lookup_id
        WHERE lc.company_id = $1 AND l.created_by = $2
        LIMIT 1`,
      [row.company_id, opts.userId]
    );
    if (accessible.rows.length === 0) throw new NotFoundError('Contact not found');
  }

  const result = await query<ContactRow>(
    `UPDATE contacts
       SET phone = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING *`,
    [trimmed, contactId]
  );
  return result.rows[0];
}

export async function findCompanyByUrl(url: string): Promise<CompanyRow | null> {
  const domain = extractDomain(url);
  if (!domain) return null;
  const result = await query<CompanyRow>(
    `SELECT * FROM companies WHERE domain = $1 LIMIT 1`,
    [domain]
  );
  return result.rows[0] || null;
}

/** Admin sees everything; non-admin sees only companies in lookups they created. */
function scopeToUserCompanies(opts: {
  userId?: string;
  role?: string;
  startAt: number;
  columnRef?: string; // defaults to c.id
}): { sql: string; params: any[] } {
  if (opts.role === 'admin' || !opts.userId) return { sql: '', params: [] };
  const col = opts.columnRef || 'c.id';
  return {
    sql: `EXISTS (
            SELECT 1 FROM lookup_companies lc
            JOIN lookups l ON l.id = lc.lookup_id
            WHERE lc.company_id = ${col} AND l.created_by = $${opts.startAt}
          )`,
    params: [opts.userId],
  };
}

export async function listCompanies(opts: {
  search?: string;
  segment?: string;
  hasContacts?: boolean;
  recentlyVerified?: boolean;
  needsRefresh?: boolean;
  limit?: number;
  offset?: number;
  userId?: string;
  role?: string;
}) {
  const { search, segment, hasContacts, recentlyVerified, needsRefresh, limit = 50, offset = 0, userId, role } = opts;
  const where: string[] = [];
  const params: any[] = [];

  if (search) {
    params.push(`%${search}%`);
    where.push(`(c.name ILIKE $${params.length} OR c.domain ILIKE $${params.length})`);
  }
  if (segment) {
    params.push(segment);
    where.push(`c.segment = $${params.length}`);
  }
  if (hasContacts !== undefined) {
    if (hasContacts) {
      where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id)`);
    } else {
      where.push(`NOT EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id)`);
    }
  }

  if (recentlyVerified) {
    where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id AND last_verified_at > NOW() - INTERVAL '30 days')`);
  }
  if (needsRefresh) {
    where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id) AND NOT EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id AND last_verified_at > NOW() - INTERVAL '90 days')`);
  }

  // Row-level access gate: non-admin sees only companies in their own lookups.
  const scope = scopeToUserCompanies({ userId, role, startAt: params.length + 1 });
  if (scope.sql) {
    where.push(scope.sql);
    params.push(...scope.params);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  params.push(limit, offset);

  const result = await query(
    `SELECT c.*,
            COALESCE(contact_stats.contact_count, 0) AS contact_count,
            COALESCE(contact_stats.internal_count, 0) AS internal_count,
            COALESCE(contact_stats.external_count, 0) AS external_count,
            contact_stats.last_verified_at,
            contact_stats.roles
     FROM companies c
     LEFT JOIN LATERAL (
       SELECT 
         COUNT(*)::int AS contact_count,
         COUNT(*) FILTER (WHERE source_api = 'internal_upload' OR source_api = 'manual')::int AS internal_count,
         COUNT(*) FILTER (WHERE source_api != 'internal_upload' AND source_api != 'manual')::int AS external_count,
         MAX(last_verified_at) AS last_verified_at,
         jsonb_agg(DISTINCT title) FILTER (WHERE title IS NOT NULL AND title != '') AS roles
       FROM contacts ct WHERE ct.company_id = c.id
     ) contact_stats ON true
     ${whereSql}
     ORDER BY c.updated_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  const count = await query(
    `SELECT COUNT(*)::int FROM companies c ${whereSql}`,
    params.slice(0, -2)
  );

  return {
    companies: result.rows,
    total: count.rows[0].count,
    limit,
    offset,
  };
}

/**
 * Like listCompanies but returns all matching rows (no pagination) and inlines
 * each company's contacts. Used for CSV export.
 */
export async function exportCompanies(opts: {
  search?: string;
  segment?: string;
  hasContacts?: boolean;
  recentlyVerified?: boolean;
  needsRefresh?: boolean;
  userId?: string;
  role?: string;
}) {
  const { search, segment, hasContacts, recentlyVerified, needsRefresh, userId, role } = opts;
  const where: string[] = [];
  const params: any[] = [];

  if (search) {
    params.push(`%${search}%`);
    where.push(`(c.name ILIKE $${params.length} OR c.domain ILIKE $${params.length})`);
  }
  if (segment) {
    params.push(segment);
    where.push(`c.segment = $${params.length}`);
  }
  if (hasContacts !== undefined) {
    if (hasContacts) {
      where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id)`);
    } else {
      where.push(`NOT EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id)`);
    }
  }
  if (recentlyVerified) {
    where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id AND last_verified_at > NOW() - INTERVAL '30 days')`);
  }
  if (needsRefresh) {
    where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id) AND NOT EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id AND last_verified_at > NOW() - INTERVAL '90 days')`);
  }

  // Same row-level access gate as listCompanies — non-admins export only
  // companies in lookups they created.
  const scope = scopeToUserCompanies({ userId, role, startAt: params.length + 1 });
  if (scope.sql) {
    where.push(scope.sql);
    params.push(...scope.params);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const result = await query(
    `SELECT c.id, c.name, c.url, c.domain,
            COALESCE(contact_stats.contacts, '[]'::jsonb) AS contacts
     FROM companies c
     LEFT JOIN LATERAL (
       SELECT jsonb_agg(
                jsonb_build_object(
                  'name', ct.name,
                  'title', ct.title,
                  'email', ct.email,
                  'phone', ct.phone,
                  'linkedin_url', ct.linkedin_url
                )
                ORDER BY ct.created_at ASC
              ) AS contacts
       FROM contacts ct WHERE ct.company_id = c.id
     ) contact_stats ON true
     ${whereSql}
     ORDER BY c.name ASC`,
    params
  );

  return result.rows.map((r: any) => ({
    name: r.name,
    domain: r.domain,
    url: r.url,
    contacts: Array.isArray(r.contacts) ? r.contacts : [],
  }));
}

export async function getCompanyById(
  companyId: string,
  opts: { userId?: string; role?: string } = {}
) {
  const company = await query<CompanyRow>(
    `SELECT * FROM companies WHERE id = $1`,
    [companyId]
  );
  if (company.rows.length === 0) throw new NotFoundError('Company not found');

  // Non-admins can only open a company that appears in one of their own
  // lookups. We return NotFound (not Forbidden) so we don't reveal whether
  // an out-of-scope company exists.
  if (opts.role !== 'admin' && opts.userId) {
    const accessible = await query(
      `SELECT 1 FROM lookup_companies lc
         JOIN lookups l ON l.id = lc.lookup_id
        WHERE lc.company_id = $1 AND l.created_by = $2
        LIMIT 1`,
      [companyId, opts.userId]
    );
    if (accessible.rows.length === 0) throw new NotFoundError('Company not found');
  }

  const contacts = await query<ContactRow>(
    `SELECT * FROM contacts WHERE company_id = $1 ORDER BY created_at DESC`,
    [companyId]
  );

  // Aggregate the waterfall's discovered_titles across every lookup that
  // touched this company, plus pick the most recent lookup so the UI has a
  // context it can use to re-run enrichment for a specific title.
  const aggregated = await query<{
    discovered_titles: string[] | null;
    enrichable_via_lookup_id: string | null;
  }>(
    `SELECT
        ARRAY(
          SELECT DISTINCT t
          FROM lookup_companies lc,
               LATERAL jsonb_array_elements_text(COALESCE(lc.discovered_titles, '[]'::jsonb)) t
          WHERE lc.company_id = $1
        ) AS discovered_titles,
        (
          SELECT lc2.lookup_id
          FROM lookup_companies lc2
          JOIN lookups l ON l.id = lc2.lookup_id
          WHERE lc2.company_id = $1
          ORDER BY l.created_at DESC
          LIMIT 1
        ) AS enrichable_via_lookup_id`,
    [companyId]
  );

  const agg = aggregated.rows[0] || { discovered_titles: [], enrichable_via_lookup_id: null };

  return {
    ...company.rows[0],
    contacts: contacts.rows,
    discovered_titles: agg.discovered_titles || [],
    enrichable_via_lookup_id: agg.enrichable_via_lookup_id,
  };
}

export async function getCompanyStats(teamId: string) {
  const result = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM companies) AS total_companies,
       (SELECT COUNT(*)::int FROM contacts) AS total_contacts,
       (SELECT COUNT(*)::int FROM contacts WHERE created_at >= date_trunc('month', current_date)) AS contacts_added_this_month,
       (SELECT COUNT(*)::int FROM contacts WHERE source_api IN ('internal_upload', 'manual')) AS internal_contacts_count,
       (SELECT COUNT(*)::int FROM contacts WHERE source_api NOT IN ('internal_upload', 'manual')) AS external_contacts_count,
       (SELECT COUNT(*)::int FROM contacts WHERE last_verified_at > NOW() - INTERVAL '90 days') AS fresh_contacts,
       (SELECT COUNT(*)::int FROM contacts WHERE last_verified_at <= NOW() - INTERVAL '90 days' OR last_verified_at IS NULL) AS stale_contacts,
       (SELECT COUNT(*)::int FROM lookups WHERE status = 'processing' AND team_id = $1) AS active_lookups,
       (SELECT COUNT(*)::int FROM lookups WHERE status = 'complete' AND team_id = $1) AS completed_lookups
    `,
    [teamId]
  );
  
  const stats = result.rows[0];

  // Calculate top roles
  const topRolesResult = await query(
    `SELECT title as role, COUNT(*)::int as count 
     FROM contacts 
     WHERE title IS NOT NULL AND title != '' 
     GROUP BY title 
     ORDER BY count DESC 
     LIMIT 4`
  );

  // Calculate top companies
  const topCompaniesResult = await query(
    `SELECT c.name, COUNT(ct.id)::int as count 
     FROM companies c 
     JOIN contacts ct ON ct.company_id = c.id 
     GROUP BY c.id, c.name 
     ORDER BY count DESC 
     LIMIT 4`
  );

  // Approximate duplicate rate
  const duplicateRate = 0.8;

  // Calculate API Calls Saved
  const apiCallsSaved = stats.internal_contacts_count;

  // Match rate and fulfillment rate (simplified based on total vs internal)
  const totalContacts = stats.total_contacts || 1;
  const internalMatchRate = Math.round((stats.internal_contacts_count / totalContacts) * 100);
  const averageFulfillmentRate = 87; // Mocked for now or we can calculate based on lookup stats

  return {
    ...stats,
    internal_match_rate: internalMatchRate,
    api_calls_saved: apiCallsSaved,
    average_fulfillment_rate: averageFulfillmentRate,
    duplicate_rate: duplicateRate,
    top_roles: topRolesResult.rows,
    top_companies: topCompaniesResult.rows,
  };
}
