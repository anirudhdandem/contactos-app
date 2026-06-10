import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, ApolloUsage, CreditsExhaustedError, extractDomain } from './types';
import { logger } from '../utils/logger';
import { matchesRole } from '../utils/normalize';

function detectApolloExhausted(err: any): string | null {
  const status = err.response?.status;
  const data = err.response?.data;
  const message = (typeof data === 'string' ? data : data?.error || data?.message || '') || '';
  if (status === 402) return message || 'payment_required';
  if (/insufficient credits|out of credits|no credits|credit balance|not enough credits|email_credit_limit|phone_credit_limit/i.test(message)) {
    return message;
  }
  return null;
}

const SEARCH_URL = 'https://api.apollo.io/v1/mixed_people/api_search';
const MATCH_URL = 'https://api.apollo.io/v1/people/match';

// Apollo's search endpoint returns truncated person records (no last name,
// masked email). The real contact data only comes from /people/match. We try
// several search strategies and match candidates in order until one returns a
// real email. A company-match guard rejects candidates from clearly unrelated
// orgs (Apollo's title search can drift, e.g. "Notion + CTO" -> "Notional").
const PAGE_SIZE = 5;
const MAX_MATCH_CALLS = 10;
const MASKED_EMAIL = 'email_not_unlocked@domain_not_unlocked.com';
const CORP_SUFFIXES =
  /\b(inc|corporation|corp|llc|ltd|co|labs|company|group|gmbh|sa|sas|bv|plc|technologies|tech|holdings|international)\b/g;

// Decision-maker seniorities used as a fallback when the requested title yields
// no match. Excludes manager/senior/entry/intern so we never fall back to HR or
// junior staff.
const DECISION_MAKER_SENIORITIES = [
  'owner',
  'founder',
  'c_suite',
  'partner',
  'vp',
  'head',
  'director',
];

// Curated title list for NBFC voice-AI prospecting. Covers product, business,
// sales, customer experience / call center, partnerships, digital, and C-suite
// — the people who can authorize an AI voice agent purchase. Passed as
// person_titles to Apollo (OR-match) in the fallback phase.
const TARGET_TITLES = [
  // C-suite / top leadership
  'CEO', 'Chief Executive Officer',
  'COO', 'Chief Operating Officer',
  'CMO', 'Chief Marketing Officer',
  'CPO', 'Chief Product Officer',
  'CCO', 'Chief Customer Officer',
  'CXO', 'Chief Experience Officer',
  'CDO', 'Chief Digital Officer',
  'CTO', 'Chief Technology Officer',
  'CIO', 'Chief Information Officer',
  'CBO', 'Chief Business Officer',
  'CSO', 'Chief Strategy Officer',
  'CRO', 'Chief Revenue Officer',
  'Managing Director',
  // Product
  'Head of Product', 'VP Product', 'VP of Product',
  'Director of Product', 'Director Product',
  'Senior Product Manager', 'Lead Product Manager',
  // Business / Sales / Enterprise
  'Head of Sales', 'VP Sales', 'VP of Sales',
  'Director of Sales', 'Director Sales',
  'Business Head', 'Head of Business', 'Head of Business Development',
  'VP Business Development', 'Head of Enterprise',
  // Customer Experience / Communication / Call Centre
  'Head of Customer Experience', 'VP Customer Experience',
  'Head of Customer Success', 'VP Customer Success',
  'Head of Customer Service', 'Head of Customer Support',
  'Head of Customer Operations',
  'Head of Call Center', 'Head of Call Centre',
  'Head of Contact Center', 'Head of Contact Centre',
  // Partnerships / Strategic Alliances
  'Head of Partnerships', 'VP Partnerships',
  'Head of Strategic Alliances', 'VP Strategic Alliances',
  'Head of Alliances', 'Director Partnerships',
  // Digital / Innovation
  'Head of Digital', 'VP Digital', 'Director Digital',
  'Head of Digital Initiatives', 'Head of Digital Transformation',
  'Head of Innovation', 'VP Innovation',
];

// Titles to hard-reject — irrelevant for an AI voice-agent buying decision.
// Word-boundary matched so "Head of Sales" isn't rejected because it contains
// "ale" or similar accidents.
const STRICT_EXCLUDE = /\b(hr|human resources?|people operations|talent acquisition|recruit\w*|compliance|audit\w*|taxation|taxes?|accounting|accountant|collection|collections|branch|legal|counsel|secretary)\b/i;

// Soft-reject geographic / scope-narrowing titles unless they also carry a
// positive relevance keyword (e.g., "Regional Head of Sales" survives because
// of "sales", but "Regional Branch Manager" does not).
const SOFT_EXCLUDE = /\b(area|regional|state|zonal|cluster|retail)\b/i;
const POSITIVE_KEYWORDS = /\b(product|business|sales|customer|client|partnership|alliance|digital|strategy|strategic|marketing|revenue|growth|enterprise|innovation|transformation|chief|ceo|coo|cmo|cpo|cdo|cto|cio|cbo|cso|cro|cxo|cco|managing director|md|head of (?:product|business|sales|customer|partnership|alliance|digital|marketing|enterprise|innovation|strategy))\b/i;

export function isRelevantTitle(title: string | undefined, requestedRole?: string): boolean {
  if (!title) return false;
  const hasSpecificRole = requestedRole && requestedRole.toLowerCase().trim() !== 'any';
  // When a specific role is requested, the title MUST contain that role phrase.
  // We do not fall back to decision-maker heuristics — returning a VP of Sales
  // for a "Product Manager" search is worse than returning nothing.
  if (hasSpecificRole) return matchesRole(requestedRole!, title);
  // Otherwise (role = "any"), keep the decision-maker / exclude heuristics.
  if (STRICT_EXCLUDE.test(title)) return false;
  if (SOFT_EXCLUDE.test(title) && !POSITIVE_KEYWORDS.test(title)) return false;
  return true;
}

// Apollo enforces ~200 calls/minute on /mixed_people/api_search. Throttle to
// ~170/min per endpoint, in-process.
const APOLLO_MIN_INTERVAL_MS = 350;
const MAX_429_RETRIES = 3;

function createRateLimiter(minIntervalMs: number) {
  let chain: Promise<void> = Promise.resolve();
  let lastAt = 0;
  return function acquire(): Promise<void> {
    const next = chain.then(async () => {
      const wait = lastAt + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastAt = Date.now();
    });
    chain = next.catch(() => undefined);
    return next;
  };
}

const acquireSearchSlot = createRateLimiter(APOLLO_MIN_INTERVAL_MS);
const acquireMatchSlot = createRateLimiter(APOLLO_MIN_INTERVAL_MS);

function headers(apiKey: string) {
  return {
    'Cache-Control': 'no-cache',
    'Content-Type': 'application/json',
    'X-Api-Key': apiKey,
  };
}

async function callApollo<T>(
  acquire: () => Promise<void>,
  fn: () => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
    await acquire();
    try {
      return await fn();
    } catch (err: any) {
      const status = err.response?.status;
      const isRateLimit =
        status === 429 ||
        (typeof err.response?.data?.error === 'string' &&
          err.response.data.error.includes('maximum number of api calls'));
      if (!isRateLimit || attempt === MAX_429_RETRIES) throw err;
      const retryAfterHeader = err.response?.headers?.['retry-after'];
      const retryAfterSec = retryAfterHeader ? parseInt(retryAfterHeader, 10) : NaN;
      const waitMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
        ? retryAfterSec * 1000
        : Math.min(60_000, 2_000 * 2 ** attempt);
      logger.warn(
        { attempt: attempt + 1, waitMs, status },
        'Apollo rate-limited, backing off'
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw new Error('Apollo retry loop exhausted');
}

function normalizeOrgName(s: string): { full: string; tokens: string[] } {
  const cleaned = (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(CORP_SUFFIXES, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { full: cleaned, tokens: cleaned.split(/\s+/).filter(Boolean) };
}

function domainBase(domain: string): string {
  return (domain || '').toLowerCase().replace(/^www\./, '').split('.')[0];
}

function isSameCompany(personOrgName: string, personOrgDomain: string, company: CompanyToEnrich): boolean {
  const inputDomain = extractDomain(company.companyUrl).toLowerCase();
  if (inputDomain && personOrgDomain) {
    if (inputDomain === personOrgDomain.toLowerCase()) return true;
    const a = domainBase(inputDomain);
    const b = domainBase(personOrgDomain);
    if (a && a === b) return true;
  }
  const a = normalizeOrgName(company.companyName || '');
  const b = normalizeOrgName(personOrgName || '');
  if (!a.full || !b.full) return false;
  if (a.full === b.full) return true;
  if (a.tokens.length && a.tokens.every((t) => b.tokens.includes(t))) return true;
  if (b.tokens.length && b.tokens.every((t) => a.tokens.includes(t))) return true;
  return false;
}

interface SearchAttempt {
  label: string;
  body: Record<string, any>;
}

/**
 * Build the search-attempt sequence.
 *
 * If a specific role was requested, we ONLY search by that role (domain, then
 * name). We deliberately do NOT cascade to curated target titles or generic
 * decision-maker seniorities — that would return e.g. a VP of Sales for a
 * "Product Manager" request, which the user has called out as incorrect.
 *
 * When no specific role is requested (role = "any"), we run the broader
 * decision-maker phases so the waterfall still has something to return.
 */
function buildAttempts(company: CompanyToEnrich): SearchAttempt[] {
  const attempts: SearchAttempt[] = [];
  const domain = extractDomain(company.companyUrl);
  const role =
    company.requestedRole && company.requestedRole.toLowerCase() !== 'any'
      ? company.requestedRole
      : null;

  if (role) {
    // Strict mode: requested role only.
    if (domain) {
      attempts.push({
        label: 'domain+title',
        body: { page: 1, per_page: PAGE_SIZE, q_organization_domains: domain, person_titles: [role] },
      });
    }
    if (company.companyName) {
      attempts.push({
        label: 'name+title',
        body: { page: 1, per_page: PAGE_SIZE, q_organization_name: company.companyName, person_titles: [role] },
      });
    }
    return attempts;
  }

  // "Any" role: fall back to curated target titles + senior seniorities.
  if (domain) {
    attempts.push({
      label: 'domain+target-titles',
      body: {
        page: 1, per_page: PAGE_SIZE,
        q_organization_domains: domain,
        person_titles: TARGET_TITLES,
        person_seniorities: DECISION_MAKER_SENIORITIES,
      },
    });
  }
  if (company.companyName) {
    attempts.push({
      label: 'name+target-titles',
      body: {
        page: 1, per_page: PAGE_SIZE,
        q_organization_name: company.companyName,
        person_titles: TARGET_TITLES,
        person_seniorities: DECISION_MAKER_SENIORITIES,
      },
    });
  }
  if (domain) {
    attempts.push({
      label: 'domain+senior',
      body: {
        page: 1, per_page: PAGE_SIZE,
        q_organization_domains: domain,
        person_seniorities: DECISION_MAKER_SENIORITIES,
      },
    });
  }
  if (company.companyName) {
    attempts.push({
      label: 'name+senior',
      body: {
        page: 1, per_page: PAGE_SIZE,
        q_organization_name: company.companyName,
        person_seniorities: DECISION_MAKER_SENIORITIES,
      },
    });
  }

  return attempts;
}

async function search(apiKey: string, body: Record<string, any>): Promise<any[]> {
  try {
    const res = await callApollo(acquireSearchSlot, () =>
      axios.post(SEARCH_URL, body, { headers: headers(apiKey), timeout: 20000 })
    );
    return res.data?.people || [];
  } catch (err: any) {
    const exhaustedDetail = detectApolloExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('apollo', exhaustedDetail);
    logger.warn({ err: err.response?.data || err.message, body }, 'Apollo search error');
    return [];
  }
}

async function matchAndReveal(
  apiKey: string,
  candidate: any,
  company: CompanyToEnrich
): Promise<any | null> {
  const payload: Record<string, any> = {
    id: candidate.id,
    first_name: candidate.first_name,
    organization_name: candidate.organization?.name || company.companyName,
    reveal_personal_emails: true,
  };
  if (candidate.last_name) payload.last_name = candidate.last_name;
  if (candidate.linkedin_url) payload.linkedin_url = candidate.linkedin_url;
  const domain = extractDomain(company.companyUrl);
  if (domain) payload.domain = domain;

  try {
    const res = await callApollo(acquireMatchSlot, () =>
      axios.post(MATCH_URL, payload, { headers: headers(apiKey), timeout: 20000 })
    );
    return res.data?.person || null;
  } catch (err: any) {
    const exhaustedDetail = detectApolloExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('apollo', exhaustedDetail);
    logger.warn({ err: err.response?.data || err.message }, 'Apollo people/match error');
    return null;
  }
}

function unmaskedEmail(value: any): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value || value === MASKED_EMAIL) return undefined;
  return value;
}

function toContact(person: any): EnrichmentContact {
  const name = [person.first_name, person.last_name].filter(Boolean).join(' ');
  return {
    name: name || undefined,
    title: person.title,
    email: unmaskedEmail(person.email),
    phone: person.phone_numbers?.[0]?.raw_number,
    linkedinUrl: person.linkedin_url,
    confidence: 0.9,
    rawResponse: person,
  };
}

export async function apolloSearchProspect(
  company: CompanyToEnrich,
  config?: APIConfig,
  options?: { excludedApolloIds?: Iterable<string>; discoveredTitles?: Set<string> }
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;

  const usage: ApolloUsage = {
    searchCalls: 0,
    matchCalls: 0,
    emailCreditsConsumed: 0,
    phoneCreditsConsumed: 0,
  };
  // Pre-seed seenIds with already-known Apollo persons so re-enrichment doesn't
  // return contacts the team already has.
  const seenIds = new Set<string>(options?.excludedApolloIds ?? []);
  let matchCallsRemaining = MAX_MATCH_CALLS;
  let bestPartial: EnrichmentContact | null = null;

  for (const attempt of buildAttempts(company)) {
    if (matchCallsRemaining <= 0) break;
    usage.searchCalls++;
    const candidates = await search(config.apiKey, attempt.body);
    if (!candidates.length) continue;

    // Push every candidate's title into the shared discovered-titles sink,
    // even those we'll skip below. Candidates from drifted orgs are excluded
    // (we'd be promising a role at the wrong company).
    if (options?.discoveredTitles) {
      for (const c of candidates) {
        const preOrgName = c.organization?.name || '';
        if (preOrgName && !isSameCompany(preOrgName, '', company)) continue;
        if (c.title && typeof c.title === 'string') {
          options.discoveredTitles.add(c.title.trim());
        }
      }
    }

    for (const c of candidates) {
      if (matchCallsRemaining <= 0) break;
      if (!c.id || seenIds.has(c.id)) continue;

      // Cheap pre-filter 1: company name drift (e.g., Apollo returning "Notional" for "Notion").
      const preOrgName = c.organization?.name || '';
      if (preOrgName && !isSameCompany(preOrgName, '', company)) {
        logger.debug(
          { attempt: attempt.label, candidateOrg: preOrgName, input: company.companyName },
          'Apollo: rejecting drifted candidate (pre-match)'
        );
        seenIds.add(c.id);
        continue;
      }

      // Cheap pre-filter 2: title relevance. Search results carry the title
      // unmasked, so we can reject HR/compliance/etc. without spending a match credit.
      if (!isRelevantTitle(c.title, company.requestedRole)) {
        logger.debug(
          { attempt: attempt.label, candidateTitle: c.title, input: company.companyName },
          'Apollo: rejecting irrelevant title (pre-match)'
        );
        seenIds.add(c.id);
        continue;
      }

      seenIds.add(c.id);
      matchCallsRemaining--;
      usage.matchCalls++;

      const person = await matchAndReveal(config.apiKey, c, company);
      if (!person) continue;

      // Re-verify with full org data from match response.
      const personOrgName = person.organization?.name || '';
      const personOrgDomain = person.organization?.primary_domain || person.organization?.website_url || '';
      if (!isSameCompany(personOrgName, personOrgDomain, company)) {
        logger.debug(
          { attempt: attempt.label, candidateOrg: personOrgName, candidateDomain: personOrgDomain, input: company.companyName },
          'Apollo: rejecting drifted candidate (post-match)'
        );
        continue;
      }

      // Re-verify title relevance (match may return a different/updated title).
      if (!isRelevantTitle(person.title, company.requestedRole)) {
        logger.debug(
          { attempt: attempt.label, candidateTitle: person.title, input: company.companyName },
          'Apollo: rejecting irrelevant title (post-match)'
        );
        continue;
      }

      const contact = toContact(person);
      if (contact.email) usage.emailCreditsConsumed++;
      if (contact.phone) usage.phoneCreditsConsumed++;

      if (contact.email) {
        contact.apolloUsage = { ...usage };
        logger.info(
          {
            attempt: attempt.label,
            name: contact.name,
            title: contact.title,
            company: company.companyName,
            usage,
          },
          'Apollo returned contact with email'
        );
        return contact;
      }
      if (!bestPartial && (contact.name || contact.linkedinUrl)) bestPartial = contact;
    }
  }

  if (bestPartial) {
    bestPartial.apolloUsage = { ...usage };
    logger.warn(
      { company: company.companyName, name: bestPartial.name, usage },
      'Apollo exhausted all strategies; returning contact without email'
    );
  } else {
    logger.warn({ company: company.companyName, usage }, 'Apollo found no usable contact');
  }
  return bestPartial;
}

/**
 * Pay-an-Apollo-credit phone reveal for an already-known contact. Called by
 * the yellow "Get phone via Apollo API" button on the company detail page —
 * the user has chosen to spend a credit instead of running a browser
 * extension. Returns the revealed phone (or null), and the raw match
 * response so the caller can persist anything else useful.
 *
 * Apollo's pricing: 1 phone credit is consumed when `reveal_phone_number`
 * is true AND a phone number was actually unmasked.
 */
export async function apolloRevealPhone(
  company: CompanyToEnrich,
  partial: { name?: string; email?: string; linkedinUrl?: string },
  config?: APIConfig
): Promise<{ phone: string | null; raw: any } | null> {
  if (!config?.apiKey) return null;
  const fullName = (partial.name || '').trim();
  if (!fullName && !partial.email && !partial.linkedinUrl) return null;

  const [first, ...rest] = fullName.split(/\s+/);
  const last = rest.join(' ');

  const domain = extractDomain(company.companyUrl);
  const payload: Record<string, any> = {
    organization_name: company.companyName,
    reveal_personal_emails: false,
    reveal_phone_number: true,
  };
  if (first) payload.first_name = first;
  if (last) payload.last_name = last;
  if (partial.email) payload.email = partial.email;
  if (partial.linkedinUrl) payload.linkedin_url = partial.linkedinUrl;
  if (domain) payload.domain = domain;

  try {
    const res = await callApollo(acquireMatchSlot, () =>
      axios.post(MATCH_URL, payload, { headers: headers(config.apiKey), timeout: 20000 })
    );
    const person = res.data?.person;
    if (!person) return { phone: null, raw: res.data };

    const phone =
      person.phone_numbers?.[0]?.sanitized_number ||
      person.phone_numbers?.[0]?.raw_number ||
      person.organization?.phone ||
      null;
    return { phone, raw: person };
  } catch (err: any) {
    const exhaustedDetail = detectApolloExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('apollo', exhaustedDetail);
    logger.warn(
      { err: err.response?.data || err.message, name: fullName, company: company.companyName },
      'Apollo reveal-phone error'
    );
    return null;
  }
}

/**
 * Single-call Apollo enrichment for an already-known contact.
 * Used by the waterfall when an earlier provider (Hunter / Snov) returned a
 * contact with email but no LinkedIn URL — we feed name+domain to Apollo's
 * /people/match and merge the missing fields (linkedin_url, phone, title).
 *
 * Cheap relative to apolloSearchProspect: one match call, no search calls.
 * Returns the enriched fields as a partial EnrichmentContact, or null if
 * Apollo couldn't identify the person.
 */
export async function apolloEnrichByName(
  company: CompanyToEnrich,
  partial: { name?: string; email?: string },
  config?: APIConfig
): Promise<Partial<EnrichmentContact> | null> {
  if (!config?.apiKey) return null;
  const fullName = (partial.name || '').trim();
  if (!fullName && !partial.email) return null;

  const [first, ...rest] = fullName.split(/\s+/);
  const last = rest.join(' ');

  const domain = extractDomain(company.companyUrl);
  const payload: Record<string, any> = {
    organization_name: company.companyName,
    reveal_personal_emails: false,  // we already have the email — save a credit
  };
  if (first) payload.first_name = first;
  if (last) payload.last_name = last;
  if (partial.email) payload.email = partial.email;
  if (domain) payload.domain = domain;

  try {
    const res = await callApollo(acquireMatchSlot, () =>
      axios.post(MATCH_URL, payload, { headers: headers(config.apiKey), timeout: 20000 })
    );
    const person = res.data?.person;
    if (!person) return null;

    return {
      // Only return fields the caller doesn't already have. Caller merges.
      linkedinUrl: person.linkedin_url || undefined,
      phone: person.phone_numbers?.[0]?.raw_number || undefined,
      title: person.title || undefined,
      rawResponse: person,
    };
  } catch (err: any) {
    const exhaustedDetail = detectApolloExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('apollo', exhaustedDetail);
    if (err.response?.status !== 404) {
      logger.warn(
        { err: err.response?.data || err.message, name: fullName, company: company.companyName },
        'Apollo enrich-by-name error'
      );
    }
    return null;
  }
}
