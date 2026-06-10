import { query } from '../config/database';
import { ForbiddenError, NotFoundError } from '../utils/errors';

/**
 * Compatibility shim for the old "leads" API.
 *
 * The data model pivoted to global companies + contacts. The /api/leads/*
 * routes are still exposed so that older frontend builds don't 500, but they
 * now read from contacts/companies via the lookup_companies join.
 *
 * New code should use /api/companies instead.
 */

export interface LeadFilters {
  teamId: string;
  campaignId?: string;
  source?: string;
  role?: string;
  search?: string;
  limit?: number;
  offset?: number;
  userId?: string;
}

function contactRowToLead(row: any) {
  return {
    id: row.id,
    campaign_id: row.lookup_id,
    campaign_name: row.lookup_name,
    company_name: row.company_name,
    company_url: row.company_url,
    segment: row.segment,
    contact_name: row.name,
    contact_title: row.title,
    email: row.email,
    phone: row.phone,
    linkedin_url: row.linkedin_url,
    source_api: row.source_api,
    confidence_score: row.confidence_score,
    enrichment_data: row.enrichment_data,
    assigned_to_role: null,
    assigned_to_member_id: null,
    created_at: row.created_at,
  };
}

export async function listLeads(filters: LeadFilters) {
  const { teamId, campaignId, source, search, limit = 100, offset = 0, userId, role } = filters;
  const conditions = ['l.team_id = $1'];
  const params: any[] = [teamId];

  if (role !== 'admin' && userId) {
    params.push(userId);
    conditions.push(`l.created_by = $${params.length}`);
  }

  if (campaignId) {
    params.push(campaignId);
    conditions.push(`lc.lookup_id = $${params.length}`);
  }
  if (source) {
    params.push(source);
    conditions.push(`ct.source_api = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    conditions.push(
      `(co.name ILIKE $${params.length} OR ct.email ILIKE $${params.length} OR ct.name ILIKE $${params.length})`
    );
  }

  const where = conditions.join(' AND ');
  params.push(limit, offset);

  const result = await query(
    `SELECT ct.*, co.name AS company_name, co.url AS company_url, co.segment,
            l.name AS lookup_name, lc.lookup_id
     FROM contacts ct
     JOIN companies co ON co.id = ct.company_id
     JOIN lookup_companies lc ON lc.company_id = co.id
     JOIN lookups l ON l.id = lc.lookup_id
     WHERE ${where}
     ORDER BY ct.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  const count = await query(
    `SELECT COUNT(*) FROM contacts ct
     JOIN companies co ON co.id = ct.company_id
     JOIN lookup_companies lc ON lc.company_id = co.id
     JOIN lookups l ON l.id = lc.lookup_id
     WHERE ${where}`,
    params.slice(0, -2)
  );

  return {
    leads: result.rows.map(contactRowToLead),
    total: parseInt(count.rows[0].count, 10),
    limit,
    offset,
  };
}

export async function getLeadById(leadId: string, teamId: string, userId?: string, role?: string) {
  const result = await query(
    `SELECT ct.*, co.name AS company_name, co.url AS company_url, co.segment,
            l.team_id, l.name AS lookup_name, lc.lookup_id, l.created_by
     FROM contacts ct
     JOIN companies co ON co.id = ct.company_id
     JOIN lookup_companies lc ON lc.company_id = co.id
     JOIN lookups l ON l.id = lc.lookup_id
     WHERE ct.id = $1
     LIMIT 1`,
    [leadId]
  );
  if (result.rows.length === 0) throw new NotFoundError('Lead not found');
  const row = result.rows[0];
  if (row.team_id !== teamId) throw new ForbiddenError();
  if (role !== 'admin' && userId && row.created_by !== userId) throw new ForbiddenError();
  return contactRowToLead(row);
}

export async function bulkAssignLeads(): Promise<{ updated: number }> {
  // Role-based assignment was on the old `leads` table. The new contacts model
  // doesn't carry assignment yet — return a no-op so the old UI doesn't 500.
  return { updated: 0 };
}

export async function getLeadStats(teamId: string, userId?: string, role?: string) {
  const extraCondition = role !== 'admin' && userId ? ` AND l.created_by = $2` : '';
  const params: any[] = [teamId];
  if (role !== 'admin' && userId) params.push(userId);

  const result = await query(
    `SELECT
       (SELECT COUNT(*)::int FROM contacts ct
          JOIN lookup_companies lc ON lc.company_id = ct.company_id
          JOIN lookups l ON l.id = lc.lookup_id
          WHERE l.team_id = $1 ${extraCondition}) AS total_leads,
       (SELECT COUNT(DISTINCT lc.lookup_id)::int FROM lookup_companies lc
          JOIN lookups l ON l.id = lc.lookup_id
          WHERE l.team_id = $1 ${extraCondition}
            AND EXISTS (SELECT 1 FROM contacts ct WHERE ct.company_id = lc.company_id)) AS campaigns_with_leads,
       (SELECT COUNT(*)::int FROM contacts ct
          JOIN lookup_companies lc ON lc.company_id = ct.company_id
          JOIN lookups l ON l.id = lc.lookup_id
          WHERE l.team_id = $1 ${extraCondition} AND ct.email IS NOT NULL AND ct.email <> '') AS leads_with_email,
       (SELECT COUNT(*)::int FROM contacts ct
          JOIN lookup_companies lc ON lc.company_id = ct.company_id
          JOIN lookups l ON l.id = lc.lookup_id
          WHERE l.team_id = $1 ${extraCondition} AND ct.phone IS NOT NULL AND ct.phone <> '') AS leads_with_phone`,
    params
  );
  return result.rows[0];
}
