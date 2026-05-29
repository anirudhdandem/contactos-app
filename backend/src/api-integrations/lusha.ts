import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

export async function lushaFindContact(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const response = await axios.get('https://api.lusha.com/company', {
      params: { domain: extractDomain(company.companyUrl) },
      headers: { api_key: config.apiKey },
      timeout: 15000,
    });
    const data = response.data?.data;
    if (!data) return null;
    return {
      name: data.name,
      email: data.email?.[0],
      phone: data.phone?.[0],
      linkedinUrl: data.linkedinUrl,
      confidence: 0.85,
      rawResponse: data,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Lusha API error');
    return null;
  }
}
