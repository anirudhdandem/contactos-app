import { query, transaction } from '../config/database';
import { extractDomain } from '../api-integrations/types';
import { NotFoundError } from '../utils/errors';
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
export async function upsertCompany(
  client: { query: typeof query },
  patch: {
    name: string;
    url?: string;
    segment?: string;
    industry?: string;
    metadata?: any;
  }
): Promise<{ id: string; created: boolean }> {
  const domain = patch.url ? extractDomain(patch.url) || null : null;
  const normalizedName = normalizeCompanyName(patch.name);

  if (domain) {
    const existing = await client.query<CompanyRow>(
      `SELECT * FROM companies WHERE domain = $1 LIMIT 1`,
      [domain]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      await client.query(
        `UPDATE companies SET
           name = COALESCE(NULLIF($1,''), name),
           url = COALESCE(NULLIF($2,''), url),
           segment = COALESCE(NULLIF($3,''), segment),
           industry = COALESCE(NULLIF($4,''), industry),
           normalized_name = COALESCE(NULLIF($5,''), normalized_name),
           updated_at = NOW()
         WHERE id = $6`,
        [patch.name, patch.url || '', patch.segment || '', patch.industry || '', normalizedName, row.id]
      );
      return { id: row.id, created: false };
    }
  }

  if (normalizedName) {
    const existing = await client.query<CompanyRow>(
      `SELECT * FROM companies WHERE normalized_name = $1 ORDER BY updated_at DESC LIMIT 1`,
      [normalizedName]
    );
    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      await client.query(
        `UPDATE companies SET
           name = COALESCE(NULLIF($1,''), name),
           url = COALESCE(NULLIF($2,''), url),
           domain = COALESCE(NULLIF($3,''), domain),
           segment = COALESCE(NULLIF($4,''), segment),
           industry = COALESCE(NULLIF($5,''), industry),
           updated_at = NOW()
         WHERE id = $6`,
        [patch.name, patch.url || '', domain || '', patch.segment || '', patch.industry || '', row.id]
      );
      return { id: row.id, created: false };
    }
  }

  const inserted = await client.query<CompanyRow>(
    `INSERT INTO companies (name, url, domain, segment, industry, metadata, normalized_name)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      patch.name,
      patch.url || null,
      domain,
      patch.segment || null,
      patch.industry || null,
      patch.metadata || null,
      normalizedName || null,
    ]
  );
  return { id: inserted.rows[0].id, created: true };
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
  }
): Promise<{ id: string; created: boolean }> {
  const normalizedTitle = normalizeTitle(data.title);

  // If email is provided, dedup on (company_id, lower(email))
  if (data.email) {
    const existing = await client.query<ContactRow>(
      `SELECT * FROM contacts WHERE company_id = $1 AND lower(email) = lower($2) LIMIT 1`,
      [companyId, data.email]
    );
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
           updated_at = NOW()
         WHERE id = $8`,
        [
          data.name || '',
          data.title || '',
          data.phone || '',
          data.linkedinUrl || '',
          normalizedTitle,
          data.confidenceScore ?? null,
          data.enrichmentData ?? null,
          row.id,
        ]
      );
      return { id: row.id, created: false };
    }
  }

  const inserted = await client.query<ContactRow>(
    `INSERT INTO contacts
       (company_id, name, title, email, phone, linkedin_url, source_api,
        confidence_score, enrichment_data, added_by_team_id, normalized_title)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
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

  await transaction(async (client) => {
    for (const r of rows) {
      if (!r.companyName) {
        stats.skipped++;
        continue;
      }
      const company = await upsertCompany(client as any, {
        name: r.companyName,
        url: r.companyUrl,
        segment: r.segment,
      });
      if (company.created) stats.companiesCreated++;
      else stats.companiesUpdated++;

      const hasContact =
        r.contactName || r.contactEmail || r.contactPhone || r.contactLinkedinUrl;
      if (hasContact) {
        const contact = await upsertContact(client as any, company.id, {
          name: r.contactName,
          title: r.contactTitle,
          email: r.contactEmail,
          phone: r.contactPhone,
          linkedinUrl: r.contactLinkedinUrl,
          sourceApi: 'internal_upload',
          teamId,
        });
        if (contact.created) stats.contactsCreated++;
        else stats.contactsUpdated++;
      }
    }
  });

  return stats;
}

/** Look up a company by URL/domain. Used for internal-DB matching. */
export async function findCompanyByUrl(url: string): Promise<CompanyRow | null> {
  const domain = extractDomain(url);
  if (!domain) return null;
  const result = await query<CompanyRow>(
    `SELECT * FROM companies WHERE domain = $1 LIMIT 1`,
    [domain]
  );
  return result.rows[0] || null;
}

export async function listCompanies(opts: {
  search?: string;
  segment?: string;
  hasContacts?: boolean;
  limit?: number;
  offset?: number;
}) {
  const { search, segment, hasContacts, limit = 50, offset = 0 } = opts;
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
  if (hasContacts) {
    where.push(`EXISTS (SELECT 1 FROM contacts WHERE company_id = c.id)`);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  params.push(limit, offset);

  const result = await query(
    `SELECT c.*,
            (SELECT COUNT(*)::int FROM contacts WHERE company_id = c.id) AS contact_count
     FROM companies c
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

export async function getCompanyById(companyId: string) {
  const company = await query<CompanyRow>(
    `SELECT * FROM companies WHERE id = $1`,
    [companyId]
  );
  if (company.rows.length === 0) throw new NotFoundError('Company not found');

  const contacts = await query<ContactRow>(
    `SELECT * FROM contacts WHERE company_id = $1 ORDER BY created_at DESC`,
    [companyId]
  );

  return { ...company.rows[0], contacts: contacts.rows };
}

export async function getCompanyStats() {
  const result = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM companies) AS total_companies,
       (SELECT COUNT(*)::int FROM contacts) AS total_contacts,
       (SELECT COUNT(*)::int FROM contacts WHERE email IS NOT NULL AND email <> '') AS contacts_with_email,
       (SELECT COUNT(*)::int FROM contacts WHERE phone IS NOT NULL AND phone <> '') AS contacts_with_phone`
  );
  return result.rows[0];
}
