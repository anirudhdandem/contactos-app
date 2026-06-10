import axios from 'axios';
import {
  CompanyToEnrich,
  EnrichmentContact,
  APIConfig,
  CreditsExhaustedError,
  extractDomain,
} from './types';
import { logger } from '../utils/logger';
import { matchesRole, normalizeCompanyName } from '../utils/normalize';

const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';

interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  raw_content?: string;
  score?: number;
}

function detectTavilyExhausted(err: any): string | null {
  const status = err.response?.status;
  const data = err.response?.data;
  const message = typeof data === 'string' ? data : data?.detail || data?.error || data?.message || '';
  if (status === 402 || status === 429) return message || `tavily ${status}`;
  if (/quota|limit|exceeded|insufficient|credit/i.test(message)) return message;
  return null;
}

const LINKEDIN_PROFILE_RE = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[^\s"')<>]+/i;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

function extractLinkedInUrl(r: TavilyResult): string | undefined {
  if (r.url && LINKEDIN_PROFILE_RE.test(r.url)) {
    const m = r.url.match(LINKEDIN_PROFILE_RE);
    return m?.[0];
  }
  const blob = `${r.title || ''} ${r.content || ''} ${r.raw_content || ''}`;
  const m = blob.match(LINKEDIN_PROFILE_RE);
  return m?.[0];
}

function parseLinkedInTitle(pageTitle: string | undefined): { name?: string; title?: string } {
  if (!pageTitle) return {};
  const cleaned = pageTitle.replace(/\s*\|\s*LinkedIn.*$/i, '').trim();
  const parts = cleaned.split(/\s+[-–|·]\s+/);
  const name = parts[0]?.trim();
  const title = parts[1]?.trim();
  return { name, title };
}

function extractEmail(r: TavilyResult): string | undefined {
  const blob = `${r.title || ''} ${r.content || ''} ${r.raw_content || ''}`;
  const m = blob.match(EMAIL_RE);
  return m?.[0];
}

/**
 * Tavily web-search fallback. Runs ONLY when Hunter/Snov/Apollo have all
 * returned nothing. Uses Tavily's free tier (1000 searches/month per account).
 *
 * Strategy: ask Tavily for the requested role at the company, restricted to
 * linkedin.com when possible. Parse the top result into a contact: name,
 * title, LinkedIn URL, and any email/phone the snippet happens to expose.
 */
export async function tavilyFindContact(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) {
    logger.info({ company: company.companyName }, 'Tavily: no API key — skipping');
    return null;
  }

  const role = company.requestedRole && company.requestedRole.toLowerCase() !== 'any'
    ? company.requestedRole
    : '';
  const domain = extractDomain(company.companyUrl);

  const queryParts = [
    role ? `"${role}"` : '',
    `"${company.companyName}"`,
    'site:linkedin.com/in',
  ].filter(Boolean);
  const searchQuery = queryParts.join(' ');

  try {
    const response = await axios.post(
      TAVILY_SEARCH_URL,
      {
        api_key: config.apiKey,
        query: searchQuery,
        search_depth: 'basic',
        max_results: 5,
        include_answer: false,
      },
      { timeout: 20000 }
    );

    const results: TavilyResult[] = response.data?.results || [];
    if (results.length === 0) {
      logger.info({ company: company.companyName, searchQuery }, 'Tavily: 0 results');
      return null;
    }

    // Build a company-name fingerprint so we can reject results that drifted
    // to a parent or sister company. e.g. searching "Paytm Money" must not
    // accept a result whose page only references "Paytm".
    const companyTokens = normalizeCompanyName(company.companyName)
      .split(' ')
      .filter((t) => t.length >= 3);
    const domainBase = domain ? domain.split('.')[0] : '';

    function isSameCompany(r: TavilyResult): boolean {
      const blob = `${r.title || ''} ${r.url || ''} ${r.content || ''}`.toLowerCase();
      if (domainBase && blob.includes(domainBase)) return true;
      if (companyTokens.length === 0) return true;
      // Every multi-letter token of the company name must appear somewhere in
      // the result blob. "paytm money" → both "paytm" AND "money" must show up.
      return companyTokens.every((t) => blob.includes(t));
    }

    // Score and rank: prefer results that mention BOTH the role and the company
    // name in title/content. If a specific role was asked for, drop results
    // whose parsed title doesn't contain it.
    for (const r of results) {
      const linkedinUrl = extractLinkedInUrl(r);
      const { name, title } = parseLinkedInTitle(r.title);
      if (!name && !linkedinUrl) continue;

      if (!isSameCompany(r)) {
        logger.debug(
          { company: company.companyName, candidateUrl: r.url, candidateTitle: r.title },
          'Tavily: rejecting result for a different company'
        );
        continue;
      }

      if (role && title && !matchesRole(role, title)) {
        logger.debug(
          { company: company.companyName, role, candidateTitle: title },
          'Tavily: rejecting result that does not match requested role'
        );
        continue;
      }

      const email = extractEmail(r);

      logger.info(
        {
          company: company.companyName,
          name,
          title,
          linkedinUrl,
          hasEmail: !!email,
          domain,
        },
        'Tavily: returning contact'
      );

      return {
        name,
        title,
        email,
        linkedinUrl,
        confidence: 0.5,
        rawResponse: r,
      };
    }

    logger.info(
      { company: company.companyName, role, count: results.length },
      'Tavily: no result matched the requested role'
    );
    return null;
  } catch (err: any) {
    const exhaustedDetail = detectTavilyExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('tavily', exhaustedDetail);
    logger.warn(
      { err: err.response?.data || err.message, company: company.companyName },
      'Tavily API error'
    );
    return null;
  }
}
