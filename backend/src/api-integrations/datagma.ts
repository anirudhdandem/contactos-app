import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

/**
 * Datagma's gateway exposes company enrichment via /v8/companyInfo. We use the
 * top employee from the company profile when present.
 *
 * Docs: https://datagma.com (gateway.datagma.net)
 */
export async function datagmaFindContact(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;

  const domain = extractDomain(company.companyUrl);
  if (!domain) return null;

  try {
    const response = await axios.get(
      'https://gateway.datagma.net/api/ingress/v8/companyInfo',
      {
        params: { company: domain, apiId: config.apiKey },
        timeout: 15000,
      }
    );

    const data = response.data;
    // Datagma sometimes returns an employees array on the enriched payload.
    const top =
      (Array.isArray(data?.employees) && data.employees[0]) ||
      data?.contact ||
      null;
    if (!top || !(top.email || top.fullName || top.linkedinUrl)) return null;

    return {
      name:
        top.fullName ||
        [top.firstName, top.lastName].filter(Boolean).join(' ') ||
        undefined,
      title: top.title || top.jobTitle,
      email: top.email,
      phone: top.phone || top.phoneNumber,
      linkedinUrl: top.linkedinUrl || top.linkedin,
      confidence: 0.78,
      rawResponse: data,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Datagma API error');
    return null;
  }
}
