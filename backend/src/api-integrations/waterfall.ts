import { query, transaction } from '../config/database';
import { decryptData } from '../utils/crypto';
import { logger } from '../utils/logger';
import { CompanyToEnrich, EnrichmentContact, APIConfig } from './types';
import { upsertCompany, upsertContact } from '../services/company.service';
import { hunterFindEmail } from './hunter';
import { snovFindEmail } from './snov';
import { apolloSearchProspect } from './apollo';
import { lushaFindContact } from './lusha';
import { proxyCurlGetProfile } from './proxycurl';
import { datagmaFindContact } from './datagma';
import { skrappFindContact } from './skrapp';
import { prospeoFindContact } from './prospeo';

export interface WaterfallStep {
  api: string;
  status: 'success' | 'failed' | 'skipped';
  foundEmail: boolean;
  foundPhone: boolean;
  durationMs: number;
  timestamp: string;
  error?: string;
}

export interface EnrichmentResult {
  companyName: string;
  companyUrl: string;
  segment?: string;
  enrichment: {
    sourceApi: string;
    contact: EnrichmentContact;
    confidenceScore: number;
    verificationTimestamp: string;
  };
  waterfallPath: WaterfallStep[];
}

async function getTeamCredentials(teamId: string): Promise<Map<string, APIConfig>> {
  const result = await query(
    `SELECT service_name, encrypted_api_key, is_active
     FROM api_credentials WHERE team_id = $1 AND is_active = true`,
    [teamId]
  );
  const map = new Map<string, APIConfig>();
  for (const row of result.rows) {
    try {
      map.set(row.service_name, {
        apiKey: decryptData(row.encrypted_api_key),
        isActive: row.is_active,
      });
    } catch (err) {
      logger.warn({ err, service: row.service_name }, 'Failed to decrypt API key');
    }
  }
  return map;
}

export async function enrichCompanyWithWaterfall(
  teamId: string,
  company: CompanyToEnrich,
  options: { includePhone: boolean } = { includePhone: false }
): Promise<EnrichmentResult> {
  const credentials = await getTeamCredentials(teamId);
  const waterfallPath: WaterfallStep[] = [];

  const sequence: Array<{
    name: string;
    handler: () => Promise<EnrichmentContact | null>;
  }> = [
    { name: 'hunter', handler: () => hunterFindEmail(company, credentials.get('hunter')) },
    { name: 'snov', handler: () => snovFindEmail(company, credentials.get('snov')) },
    { name: 'proxycurl', handler: () => proxyCurlGetProfile(company, credentials.get('proxycurl')) },
    { name: 'lusha', handler: () => lushaFindContact(company, credentials.get('lusha')) },
    { name: 'datagma', handler: () => datagmaFindContact(company, credentials.get('datagma')) },
    { name: 'skrapp', handler: () => skrappFindContact(company, credentials.get('skrapp')) },
    { name: 'apollo', handler: () => apolloSearchProspect(company, credentials.get('apollo')) },
    { name: 'prospeo', handler: () => prospeoFindContact(company, credentials.get('prospeo')) },
  ];

  let finalContact: EnrichmentContact | null = null;
  let sourceApi = 'none';

  for (const step of sequence) {
    const stepStart = Date.now();
    if (!credentials.get(step.name)) {
      waterfallPath.push({
        api: step.name,
        status: 'skipped',
        foundEmail: false,
        foundPhone: false,
        durationMs: 0,
        timestamp: new Date().toISOString(),
        error: 'API not configured',
      });
      continue;
    }

    try {
      const result = await step.handler();
      const durationMs = Date.now() - stepStart;

      if (result?.email) {
        finalContact = result;
        sourceApi = step.name;
        waterfallPath.push({
          api: step.name,
          status: 'success',
          foundEmail: true,
          foundPhone: !!result.phone,
          durationMs,
          timestamp: new Date().toISOString(),
        });
        break;
      }

      waterfallPath.push({
        api: step.name,
        status: 'failed',
        foundEmail: false,
        foundPhone: !!result?.phone,
        durationMs,
        timestamp: new Date().toISOString(),
        error: result ? 'No email found' : 'No results',
      });
    } catch (err: any) {
      waterfallPath.push({
        api: step.name,
        status: 'failed',
        foundEmail: false,
        foundPhone: false,
        durationMs: Date.now() - stepStart,
        timestamp: new Date().toISOString(),
        error: err.message,
      });
    }
  }

  return {
    companyName: company.companyName,
    companyUrl: company.companyUrl,
    segment: company.segment,
    enrichment: {
      sourceApi,
      contact: finalContact || {},
      confidenceScore: finalContact?.confidence || 0,
      verificationTimestamp: new Date().toISOString(),
    },
    waterfallPath,
  };
}

/**
 * Persist a waterfall result into the global companies + contacts tables and
 * link the company to the originating lookup. Anyone in any team can later
 * benefit from this enrichment via the internal-DB match step.
 */
export async function saveEnrichmentResult(
  campaignId: string,
  teamId: string,
  result: EnrichmentResult,
  _assignedRole?: string
): Promise<void> {
  const contact = result.enrichment.contact;

  await transaction(async (client) => {
    const { id: companyId } = await upsertCompany(client as any, {
      name: result.companyName,
      url: result.companyUrl,
      segment: result.segment,
    });

    if (contact && (contact.email || contact.name || contact.linkedinUrl)) {
      await upsertContact(client as any, companyId, {
        name: contact.name,
        title: contact.title,
        email: contact.email,
        phone: contact.phone,
        linkedinUrl: contact.linkedinUrl,
        sourceApi: result.enrichment.sourceApi,
        confidenceScore: result.enrichment.confidenceScore,
        enrichmentData: result,
        teamId,
      });
    }

    await client.query(
      `INSERT INTO lookup_companies (lookup_id, company_id, matched_from_internal)
       VALUES ($1, $2, false)
       ON CONFLICT DO NOTHING`,
      [campaignId, companyId]
    );
  });
}
