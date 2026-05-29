import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

export async function hunterFindEmail(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const response = await axios.get('https://api.hunter.io/v2/domain-search', {
      params: {
        domain: extractDomain(company.companyUrl),
        api_key: config.apiKey,
        limit: 1,
      },
      timeout: 15000,
    });
    const data = response.data?.data;
    const top = data?.emails?.[0];
    if (!top?.value) return null;
    return {
      name: [top.first_name, top.last_name].filter(Boolean).join(' '),
      title: top.position,
      email: top.value,
      linkedinUrl: top.linkedin,
      confidence: (top.confidence || 80) / 100,
      rawResponse: data,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Hunter API error');
    return null;
  }
}
