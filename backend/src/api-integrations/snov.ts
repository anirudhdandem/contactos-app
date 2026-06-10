import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, CreditsExhaustedError, extractDomain } from './types';
import { logger } from '../utils/logger';
import { snovExchangeToken } from './usage';
import { matchesRole } from '../utils/normalize';
import { isRelevantTitle } from './apollo';

function detectSnovExhausted(err: any): string | null {
  const status = err.response?.status;
  const data = err.response?.data;
  const message =
    (typeof data === 'string' ? data : data?.message || data?.error_message || '') || '';
  if (status === 402) return message || 'payment_required';
  if (status === 403 && /limit|credit|balance|quota/i.test(message)) return message;
  if (/limit reached|insufficient|out of credits|no credits|exhausted|quota/i.test(message)) {
    return message;
  }
  return null;
}

export async function snovFindEmail(
  company: CompanyToEnrich,
  config?: APIConfig,
  ctx?: { discoveredTitles?: Set<string> }
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) {
    logger.info({ company: company.companyName }, 'Snov: no API key configured — skipping');
    return null;
  }

  // Snov's v2 /domain-emails-with-info endpoint REQUIRES a domain — it has
  // no name-to-domain fallback like Hunter. If our resolver couldn't find
  // one, calling Snov returns "Domain parameter is required" AND a misleading
  // "ran out of credits" message in the same response. Short-circuit here so
  // we don't burn time or pollute logs.
  const domain = extractDomain(company.companyUrl);
  if (!domain) {
    logger.info(
      { company: company.companyName },
      'Snov: skipped (no domain available — Snov v2 requires a domain)'
    );
    return null;
  }

  try {
    const accessToken = await snovExchangeToken(config.apiKey);

    const response = await axios.get('https://api.snov.io/v2/domain-emails-with-info', {
      params: {
        domain,
        type: 'personal',
        limit: 20,
        access_token: accessToken,
      },
      timeout: 15000,
    });

    const emails: any[] = response.data?.emails || [];

    // Feed every position into the shared discovered-titles sink so the
    // waterfall can surface "other roles available" suggestions in the UI.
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
      'Snov: domain-emails results'
    );

    if (emails.length === 0) {
      logger.info({ company: company.companyName, domain }, 'Snov: API returned 0 emails');
      return null;
    }
    if (filtered.length === 0) {
      logger.info(
        { company: company.companyName, rawTitles: emails.map((e) => e.position).slice(0, 5) },
        'Snov: all emails filtered out as junior/HR/compliance/etc'
      );
      return null;
    }

    let top = null;
    const hasSpecificRole = company.requestedRole && company.requestedRole.toLowerCase() !== 'any';

    if (hasSpecificRole) {
      top = filtered.find(e => e.position && matchesRole(company.requestedRole!, e.position));
      if (!top) {
        logger.info(
          {
            company: company.companyName,
            requestedRole: company.requestedRole,
            availableTitles: filtered.map((e) => e.position).slice(0, 5),
          },
          'Snov: no email matches requested role — returning null'
        );
        return null;
      }
    } else {
      top =
        filtered.find((e) => e.emailStatus === 'valid' || e.status === 'valid') ||
        filtered[0];
    }

    if (!top?.email) return null;
    logger.info(
      {
        name: [top.firstName, top.lastName].filter(Boolean).join(' '),
        title: top.position,
        company: company.companyName,
      },
      'Snov: returning contact'
    );
    return {
      name: [top.firstName, top.lastName].filter(Boolean).join(' '),
      title: top.position,
      email: top.email,
      linkedinUrl: top.sourcePage || top.social_links?.linkedin || undefined,
      confidence: 0.85,
      rawResponse: response.data,
    };
  } catch (err: any) {
    const exhaustedDetail = detectSnovExhausted(err);
    if (exhaustedDetail) throw new CreditsExhaustedError('snov', exhaustedDetail);
    if (err.response?.status !== 404) {
      logger.warn({ err: err.response?.data || err.message, company: company.companyName }, 'Snov API error');
    }
    return null;
  }
}

export async function snovFindEmailByUrl(
  url: string,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const accessToken = await snovExchangeToken(config.apiKey);
    const response = await axios.post('https://api.snov.io/v1/get-emails-from-url', { url }, {
      params: { access_token: accessToken },
      timeout: 15000,
    });

    const data = response.data?.data;
    if (!data?.emails || data.emails.length === 0) return null;
    
    const topEmail = data.emails.find((e: any) => e.emailStatus === 'valid') || data.emails[0];

    return {
      name: data.name,
      title: data.jobTitle,
      email: topEmail.email,
      linkedinUrl: url,
      confidence: topEmail.emailStatus === 'valid' ? 0.9 : 0.7,
      rawResponse: data,
    };
  } catch (err: any) {
    if (err.response?.status !== 404) {
      logger.warn({ err: err.response?.data || err.message }, 'Snov URL API error');
    }
    return null;
  }
}

export async function snovFindEmailByName(
  company: CompanyToEnrich,
  firstName: string,
  lastName: string,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const accessToken = await snovExchangeToken(config.apiKey);
    const domain = extractDomain(company.companyUrl);
    const response = await axios.post('https://api.snov.io/v1/get-emails-from-names', {
      firstName,
      lastName,
      domain
    }, {
      params: { access_token: accessToken },
      timeout: 15000,
    });

    const data = response.data?.data;
    if (!data?.emails || data.emails.length === 0) return null;
    
    const topEmail = data.emails.find((e: any) => e.emailStatus === 'valid') || data.emails[0];

    return {
      name: `${firstName} ${lastName}`.trim(),
      title: data.jobTitle || company.requestedRole || '',
      email: topEmail.email,
      confidence: topEmail.emailStatus === 'valid' ? 0.9 : 0.7,
      rawResponse: data,
    };
  } catch (err: any) {
    if (err.response?.status !== 404) {
      logger.warn({ err: err.response?.data || err.message }, 'Snov Name API error');
    }
    return null;
  }
}
