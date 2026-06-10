import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, CreditsExhaustedError, extractDomain } from './types';
import { logger } from '../utils/logger';
import { matchesRole } from '../utils/normalize';
import { isRelevantTitle } from './apollo';

function detectHunterExhausted(err: any): string | null {
  const status = err.response?.status;
  const errors = err.response?.data?.errors;
  const firstId = errors?.[0]?.id;
  const firstDetails = errors?.[0]?.details || '';
  if (status === 451 || firstId === 'usage_exceeded') {
    return firstDetails || 'usage_exceeded';
  }
  if (typeof firstDetails === 'string' && /usage|quota|exceeded/i.test(firstDetails)) {
    return firstDetails;
  }
  return null;
}

export async function hunterFindEmail(
  company: CompanyToEnrich,
  config?: APIConfig,
  ctx?: { discoveredTitles?: Set<string> }
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) {
    logger.info({ company: company.companyName }, 'Hunter: no API key configured — skipping');
    return null;
  }
  // Hunter requires a domain. URL-less companies are deferred via the
  // deferred-bucket UI — they don't reach the waterfall.
  const domain = extractDomain(company.companyUrl);
  if (!domain) {
    logger.info({ company: company.companyName }, 'Hunter: no domain — skipping');
    return null;
  }

  try {
    const response = await axios.get('https://api.hunter.io/v2/domain-search', {
      params: {
        domain,
        type: 'personal',
        api_key: config.apiKey,
        limit: 10,
      },
      timeout: 15000,
    });
    const data = response.data?.data;
    const emails: any[] = data?.emails || [];

    // Feed every position we saw into the shared discovered-titles sink so
    // the waterfall can show "other roles available at this company" when
    // nothing matches the requested role.
    if (ctx?.discoveredTitles) {
      for (const e of emails) {
        if (e?.position && typeof e.position === 'string') {
          ctx.discoveredTitles.add(e.position.trim());
        }
      }
    }

    const filtered = emails.filter((e) => isRelevantTitle(e.position, company.requestedRole));
    logger.info(
      {
        company: company.companyName,
        role: company.requestedRole,
        domain,
        rawEmails: emails.length,
        afterTitleFilter: filtered.length,
      },
      'Hunter: domain-search results'
    );

    if (emails.length === 0) {
      logger.info({ company: company.companyName, domain }, 'Hunter: API returned 0 emails');
      return null;
    }
    if (filtered.length === 0) {
      logger.info(
        { company: company.companyName, rawTitles: emails.map((e) => e.position).slice(0, 5) },
        'Hunter: all emails filtered out as junior/HR/compliance/etc'
      );
      return null;
    }

    let top = null;
    const hasSpecificRole = company.requestedRole && company.requestedRole.toLowerCase() !== 'any';

    if (hasSpecificRole) {
      // Strict role match. NO fallback to emails[0] — returning a random
      // engineer for a "Product Manager" request is worse than returning
      // nothing (the waterfall will let Snov / Apollo try next).
      top = filtered.find(e => e.position && matchesRole(company.requestedRole!, e.position));
      if (!top) {
        logger.info(
          {
            company: company.companyName,
            requestedRole: company.requestedRole,
            availableTitles: filtered.map((e) => e.position).slice(0, 5),
          },
          'Hunter: no email matches requested role — returning null (waterfall will try next provider)'
        );
        return null;
      }
    } else {
      top = filtered.slice().sort((a, b) => (b.confidence || 0) - (a.confidence || 0))[0];
    }

    if (top && (top.confidence ?? 0) < 50) {
      logger.info(
        { name: `${top.first_name || ''} ${top.last_name || ''}`.trim(), confidence: top.confidence, company: company.companyName },
        'Hunter: rejecting low-confidence email'
      );
      top = null;
    }

    if (!top?.value) return null;
    logger.info(
      {
        name: [top.first_name, top.last_name].filter(Boolean).join(' '),
        title: top.position,
        confidence: top.confidence,
        company: company.companyName,
      },
      'Hunter: returning contact'
    );
    return {
      name: [top.first_name, top.last_name].filter(Boolean).join(' '),
      title: top.position,
      email: top.value,
      linkedinUrl: top.linkedin,
      confidence: (top.confidence || 80) / 100,
      rawResponse: data,
    };
  } catch (err: any) {
    const exhaustedDetail = detectHunterExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('hunter', exhaustedDetail);
    if (err.response?.status !== 404 && err.response?.status !== 400) {
      logger.warn({ err: err.response?.data?.errors || err.message, company: company.companyName }, 'Hunter API error');
    }
    return null;
  }
}

export async function hunterFindEmailByName(
  company: CompanyToEnrich,
  firstName: string,
  lastName: string,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const response = await axios.get('https://api.hunter.io/v2/email-finder', {
      params: {
        domain: extractDomain(company.companyUrl),
        first_name: firstName,
        last_name: lastName,
        api_key: config.apiKey,
      },
      timeout: 15000,
    });
    
    const data = response.data?.data;
    if (!data?.email) return null;
    
    return {
      name: `${firstName} ${lastName}`.trim(),
      title: data.position || company.requestedRole || '',
      email: data.email,
      linkedinUrl: data.linkedin_url,
      confidence: (data.score || 80) / 100,
      rawResponse: data,
    };
  } catch (err: any) {
    if (err.response?.status !== 404 && err.response?.status !== 400) {
      logger.warn({ err: err.response?.data?.errors || err.message }, 'Hunter Email Finder API error');
    }
    return null;
  }
}
