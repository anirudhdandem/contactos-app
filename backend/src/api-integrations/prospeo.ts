import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

/**
 * Prospeo integration — uses a two-step Search → Enrich flow:
 *   1. Search for people at the company domain (costs 1 credit per search)
 *   2. Enrich the top result by person_id to get verified email (1 credit per email found)
 *
 * Auth: X-KEY header with API key (free API access for all users)
 * Docs: https://prospeo.io/api-docs
 */

interface ProspeoSearchResult {
  person?: {
    person_id: string;
    first_name?: string;
    last_name?: string;
    full_name?: string;
    linkedin_url?: string;
    current_job_title?: string;
  };
  company?: {
    name?: string;
    website?: string;
    domain?: string;
  };
}

interface ProspeoEnrichedPerson {
  person_id: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  linkedin_url?: string;
  current_job_title?: string;
  email?: {
    status?: string;
    revealed?: boolean;
    email?: string;
    verification_method?: string;
  };
  mobile?: {
    status?: string;
    revealed?: boolean;
    mobile?: string;
  };
}

/**
 * Search for a person at a company domain, then enrich to get verified email.
 * Returns null if no results or no email found.
 */
export async function prospeoFindContact(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;

  const domain = extractDomain(company.companyUrl);
  if (!domain) return null;

  const headers = {
    'Content-Type': 'application/json',
    'X-KEY': config.apiKey,
  };

  try {
    // Step 1: Search for people at this company domain
    const searchResponse = await axios.post(
      'https://api.prospeo.io/search-person',
      {
        page: 1,
        filters: {
          company: {
            websites: {
              include: [domain],
            },
          },
        },
      },
      { headers, timeout: 20000 }
    );

    if (searchResponse.data?.error) {
      logger.warn(
        { error_code: searchResponse.data.error_code },
        'Prospeo search returned error'
      );
      return null;
    }

    const results: ProspeoSearchResult[] = searchResponse.data?.results;
    if (!results || results.length === 0) return null;

    // Take the first result and enrich it to get verified email
    const topPerson = results[0].person;
    if (!topPerson?.person_id) return null;

    // Step 2: Enrich by person_id to reveal email
    const enrichResponse = await axios.post(
      'https://api.prospeo.io/enrich-person',
      {
        only_verified_email: true,
        data: {
          person_id: topPerson.person_id,
        },
      },
      { headers, timeout: 20000 }
    );

    if (enrichResponse.data?.error) {
      // NO_MATCH or INSUFFICIENT_CREDITS — not necessarily fatal
      logger.debug(
        { error_code: enrichResponse.data.error_code },
        'Prospeo enrich returned error (may be no match)'
      );
      return null;
    }

    const enriched: ProspeoEnrichedPerson = enrichResponse.data?.person;
    if (!enriched) return null;

    const email = enriched.email?.revealed ? enriched.email.email : undefined;
    const phone = enriched.mobile?.revealed ? enriched.mobile.mobile : undefined;

    return {
      name: enriched.full_name ||
        [enriched.first_name, enriched.last_name].filter(Boolean).join(' ') ||
        undefined,
      title: enriched.current_job_title,
      email,
      phone,
      linkedinUrl: enriched.linkedin_url,
      confidence: enriched.email?.status === 'VERIFIED' ? 0.95 : 0.8,
      rawResponse: enrichResponse.data,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Prospeo API error');
    return null;
  }
}
