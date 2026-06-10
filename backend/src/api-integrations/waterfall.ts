import { query, transaction } from '../config/database';
import { publishLog } from '../config/redis';
import { logger } from '../utils/logger';
import { CompanyToEnrich, EnrichmentContact } from './types';
import { upsertCompany, upsertContact } from '../services/company.service';
import { apolloSearchProspect, apolloEnrichByName } from './apollo';
import { hunterFindEmail } from './hunter';
import { snovFindEmail } from './snov';
import { tavilyFindContact } from './tavily';
import { runWithKeyRotation, hasUsableKey } from './key-rotation';

/**
 * Score how complete a contact's record is. Higher is better.
 * Used to pick the best contact when multiple providers returned data.
 */
function completenessScore(c: EnrichmentContact): number {
  let s = 0;
  if (c.email) s += 5;
  if (c.linkedinUrl) s += 4;
  if (c.name) s += 2;
  if (c.title) s += 1;
  if (c.phone) s += 1;
  return s;
}

/** A "complete" contact has the core fields the user cares about. */
function isCompleteContact(c: EnrichmentContact): boolean {
  return !!(c.email && c.linkedinUrl && c.name);
}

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

// Order matters: Hunter (cheapest) → Snov → Apollo (paid) → Tavily (free
// web-search fallback, runs only if the paid providers all came up empty).
const WATERFALL_PROVIDERS: ReadonlyArray<{
  name: 'hunter' | 'snov' | 'apollo' | 'tavily';
  call: (
    company: CompanyToEnrich,
    config: { apiKey: string; isActive: boolean },
    ctx: { excludedApolloIds: Set<string>; discoveredTitles: Set<string> }
  ) => Promise<EnrichmentContact | null>;
}> = [
  {
    name: 'hunter',
    call: (company, config, ctx) =>
      hunterFindEmail(company, config, { discoveredTitles: ctx.discoveredTitles }),
  },
  {
    name: 'snov',
    call: (company, config, ctx) =>
      snovFindEmail(company, config, { discoveredTitles: ctx.discoveredTitles }),
  },
  {
    name: 'apollo',
    call: (company, config, ctx) =>
      apolloSearchProspect(company, config, {
        excludedApolloIds: ctx.excludedApolloIds,
        discoveredTitles: ctx.discoveredTitles,
      }),
  },
  {
    name: 'tavily',
    call: (company, config) => tavilyFindContact(company, config),
  },
] as const;

/**
 * Return the Apollo person IDs of contacts we've already saved for this company.
 * Used so re-enrichment doesn't return the same people again.
 */
async function getExistingApolloIds(companyId: string | undefined): Promise<string[]> {
  if (!companyId) return [];
  const result = await query(
    `SELECT enrichment_data->'enrichment'->'contact'->'rawResponse'->>'id' AS apollo_id
     FROM contacts
     WHERE company_id = $1`,
    [companyId]
  );
  return result.rows.map((r: any) => r.apollo_id).filter((id: string | null) => !!id);
}

/**
 * Hunter -> Snov -> Apollo waterfall. For each requested role, we try each
 * provider in order. Within a single provider step, we rotate through all the
 * team's API keys for that provider (skipping keys with no credits, marking
 * keys that the provider says are exhausted). When a provider has no usable
 * keys, or returns no contact, we move on to the next provider. The first
 * provider to return a usable contact wins.
 */
export async function enrichCompanyWithWaterfall(
  campaignId: string,
  teamId: string,
  company: CompanyToEnrich,
  options: { includePhone: boolean; roleGaps: Record<string, number> }
): Promise<void> {
  const currentGaps = { ...options.roleGaps };
  const roles = Object.keys(currentGaps).filter((r) => currentGaps[r] > 0);
  if (roles.length === 0) return;

  // Pre-check which providers have any usable key at all. This is a single
  // query per provider per company so we don't spam the log with "no credentials"
  // for every role.
  const providerAvailability: Record<string, boolean> = {};
  for (const p of WATERFALL_PROVIDERS) {
    providerAvailability[p.name] = await hasUsableKey(teamId, p.name);
  }
  if (!Object.values(providerAvailability).some(Boolean)) {
    await publishLog(
      campaignId,
      JSON.stringify({
        type: 'warn',
        message: `No usable API keys configured — skipping ${company.companyName}`,
      })
    );
    return;
  }

  // Track Apollo person IDs we've already saved for this company, so a later
  // role in this run (or a later re-enrichment) doesn't pull them again.
  const excludedApolloIds = new Set<string>(await getExistingApolloIds(company.id));

  // Titles seen across providers for this company in this run, kept across
  // roles so the "other roles available" list isn't fragmented per role.
  const discoveredTitles = new Set<string>();

  for (const role of roles) {
    company.requestedRole = role;
    const waterfallPath: WaterfallStep[] = [];

    // Best contact across all providers for this role. We don't break on the
    // first match — we keep going if the match is incomplete, in case a later
    // provider returns a more complete one. (If it IS complete, we exit early
    // to save credits.)
    let bestContact: EnrichmentContact | null = null;
    let bestProvider: 'hunter' | 'snov' | 'apollo' | 'tavily' | null = null;

    for (const provider of WATERFALL_PROVIDERS) {
      // Tavily is the last-resort web-search fallback: only run it if Hunter,
      // Snov and Apollo all came back with nothing for this role. Skip it the
      // moment one of the paid providers produced any usable contact.
      if (provider.name === 'tavily' && bestContact) {
        waterfallPath.push({
          api: provider.name,
          status: 'skipped',
          foundEmail: false,
          foundPhone: false,
          durationMs: 0,
          timestamp: new Date().toISOString(),
          error: 'Skipped — earlier provider already returned a contact',
        });
        continue;
      }

      if (!providerAvailability[provider.name]) {
        waterfallPath.push({
          api: provider.name,
          status: 'skipped',
          foundEmail: false,
          foundPhone: false,
          durationMs: 0,
          timestamp: new Date().toISOString(),
          error: 'No usable API keys',
        });
        continue;
      }

      const stepStart = Date.now();
      await publishLog(
        campaignId,
        JSON.stringify({
          type: 'log',
          message: `${provider.name}: looking up ${role} at ${company.companyName}...`,
        })
      );

      let contact: EnrichmentContact | null = null;
      let stepError: string | undefined;
      let ranOutOfKeys = false;

      try {
        const outcome = await runWithKeyRotation(
          campaignId,
          teamId,
          provider.name,
          (config) => provider.call(company, config, { excludedApolloIds, discoveredTitles })
        );
        contact = outcome.result;
        ranOutOfKeys = outcome.ranOutOfKeys;
        if (ranOutOfKeys) {
          providerAvailability[provider.name] = false;
        }
      } catch (err: any) {
        stepError = err.message;
        logger.warn(
          { err, provider: provider.name, company: company.companyName },
          'waterfall step threw'
        );
      }

      const durationMs = Date.now() - stepStart;
      const hasAnyData = !!(contact && (contact.email || contact.name || contact.linkedinUrl));

      waterfallPath.push({
        api: provider.name,
        status: hasAnyData ? 'success' : 'failed',
        foundEmail: !!contact?.email,
        foundPhone: !!contact?.phone,
        durationMs,
        timestamp: new Date().toISOString(),
        error:
          stepError ||
          (ranOutOfKeys ? 'All keys exhausted' : hasAnyData ? undefined : 'No contact found'),
      });

      if (hasAnyData && contact) {
        // Apollo-only: track this person ID so subsequent roles skip them.
        if (provider.name === 'apollo') {
          const apolloId = contact.rawResponse?.id;
          if (apolloId) excludedApolloIds.add(apolloId);
        }

        // Keep the most-complete contact across providers.
        if (!bestContact || completenessScore(contact) > completenessScore(bestContact)) {
          bestContact = contact;
          bestProvider = provider.name;
        }

        await publishLog(
          campaignId,
          JSON.stringify({
            type: 'log',
            message: `${provider.name}: found ${contact.name || 'contact'} (${contact.title || 'no title'}, ${contact.email || 'no email'}, ${contact.linkedinUrl ? 'has LinkedIn' : 'no LinkedIn'})`,
          })
        );

        // Early exit if we have everything we need.
        if (isCompleteContact(contact)) {
          break;
        }
        // Otherwise keep cascading — Snov / Apollo may have the missing fields.
        continue;
      }

      await publishLog(
        campaignId,
        JSON.stringify({
          type: 'log',
          message: `${provider.name}: no ${role} found for ${company.companyName}${
            stepError ? ` (${stepError})` : ''
          }`,
        })
      );
    }

    // Enrichment step: if we have a contact but it's missing the LinkedIn URL,
    // and we haven't already tried Apollo for it, call Apollo's people/match
    // with name+domain. Single match call, no full search.
    if (
      bestContact &&
      bestContact.name &&
      !bestContact.linkedinUrl &&
      bestProvider !== 'apollo' &&
      providerAvailability['apollo']
    ) {
      try {
        const enrichOutcome = await runWithKeyRotation(
          campaignId,
          teamId,
          'apollo',
          (config) => apolloEnrichByName(company, { name: bestContact!.name, email: bestContact!.email }, config)
        );
        const enrich = enrichOutcome.result;
        if (enrich) {
          if (!bestContact.linkedinUrl && enrich.linkedinUrl) bestContact.linkedinUrl = enrich.linkedinUrl;
          if (!bestContact.phone && enrich.phone) bestContact.phone = enrich.phone;
          if (!bestContact.title && enrich.title) bestContact.title = enrich.title;
          await publishLog(
            campaignId,
            JSON.stringify({
              type: 'log',
              message: `apollo (enrich): added ${enrich.linkedinUrl ? 'LinkedIn ' : ''}${enrich.phone ? 'phone ' : ''}for ${bestContact.name}`,
            })
          );
        }
        if (enrichOutcome.ranOutOfKeys) providerAvailability['apollo'] = false;
      } catch (err: any) {
        logger.warn({ err, company: company.companyName }, 'Apollo enrich-by-name failed');
      }
    }

    if (bestContact && bestProvider) {
      const enrichmentResult: EnrichmentResult = {
        companyName: company.companyName,
        companyUrl: company.companyUrl,
        segment: company.segment,
        enrichment: {
          sourceApi: bestProvider,
          contact: bestContact,
          confidenceScore: bestContact.confidence || 0,
          verificationTimestamp: new Date().toISOString(),
        },
        waterfallPath,
      };
      await saveEnrichmentResult(campaignId, teamId, enrichmentResult);

      const u = bestContact.apolloUsage;
      const usageStr = u
        ? ` [credits: ${u.emailCreditsConsumed} email, ${u.phoneCreditsConsumed} phone; calls: ${u.searchCalls} search, ${u.matchCalls} match]`
        : '';
      await publishLog(
        campaignId,
        JSON.stringify({
          type: 'success',
          message: `saved ${bestContact.name || 'contact'} (${bestContact.title || 'no title'}, ${bestContact.email || 'no email'}, ${bestContact.linkedinUrl ? 'has LinkedIn' : 'no LinkedIn'}) for ${company.companyName} via ${bestProvider}${usageStr}`,
        })
      );
    } else {
      await publishLog(
        campaignId,
        JSON.stringify({
          type: 'warn',
          message: `No ${role} found for ${company.companyName} across all providers`,
        })
      );
    }
  }

  // Persist the discovered-title list so the UI can offer "other roles
  // available at this company" chips. We always overwrite — the latest set
  // reflects the latest probe across providers. Capped at 50 entries to keep
  // the JSONB column small.
  if (company.id) {
    const titles = Array.from(discoveredTitles)
      .filter((t) => t && t.length > 0)
      .slice(0, 50);
    await query(
      `UPDATE lookup_companies
         SET discovered_titles = $1
       WHERE lookup_id = $2 AND company_id = $3`,
      [JSON.stringify(titles), campaignId, company.id]
    );
  }
}

/**
 * Persist a result into the global companies + contacts tables and link the
 * company to the originating lookup.
 */
export async function saveEnrichmentResult(
  campaignId: string,
  teamId: string,
  result: EnrichmentResult,
  _assignedRole?: string
): Promise<void> {
  const contact = result.enrichment.contact;

  // Backfill the company URL from Apollo's organization data if our row didn't
  // have one — Apollo's people/match response carries website_url and
  // primary_domain on the organization object.
  const apolloOrg = contact?.rawResponse?.organization;
  const discoveredUrl =
    apolloOrg?.website_url ||
    (apolloOrg?.primary_domain ? `https://${apolloOrg.primary_domain}` : '');
  const finalUrl = result.companyUrl || discoveredUrl || '';

  await transaction(async (client) => {
    const { id: companyId } = await upsertCompany(client as any, {
      name: result.companyName,
      url: finalUrl,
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
