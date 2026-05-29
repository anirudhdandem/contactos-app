import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

/**
 * Skrapp.io domain-search returns up to N employees for a given domain along
 * with their guessed emails.
 *
 * Docs: https://skrapp.io/api
 */
export async function skrappFindContact(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;

  const domain = extractDomain(company.companyUrl);
  if (!domain) return null;

  try {
    const response = await axios.get('https://api.skrapp.io/api/v3/company', {
      params: { domain, limit: 1 },
      headers: { 'X-Access-Key': config.apiKey },
      timeout: 15000,
    });

    const top =
      response.data?.employees?.[0] ||
      response.data?.data?.employees?.[0] ||
      null;
    if (!top?.email && !top?.fullName) return null;

    return {
      name:
        top.fullName ||
        [top.firstName, top.lastName].filter(Boolean).join(' ') ||
        undefined,
      title: top.position || top.title,
      email: top.email,
      linkedinUrl: top.linkedinUrl,
      confidence: 0.8,
      rawResponse: top,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Skrapp API error');
    return null;
  }
}
