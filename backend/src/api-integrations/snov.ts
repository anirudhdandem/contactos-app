import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';
import { snovExchangeToken } from './usage';

export async function snovFindEmail(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    // Snov.io requires a fresh OAuth access token derived from "user_id:secret".
    const accessToken = await snovExchangeToken(config.apiKey);

    const response = await axios.get('https://api.snov.io/v2/domain-emails-with-info', {
      params: {
        domain: extractDomain(company.companyUrl),
        type: 'all',
        limit: 1,
        access_token: accessToken,
      },
      timeout: 15000,
    });
    const top = response.data?.emails?.[0];
    if (!top?.email) return null;
    return {
      name: [top.firstName, top.lastName].filter(Boolean).join(' '),
      title: top.position,
      email: top.email,
      confidence: 0.85,
      rawResponse: response.data,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Snov API error');
    return null;
  }
}
