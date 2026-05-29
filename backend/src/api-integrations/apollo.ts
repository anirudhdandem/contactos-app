import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

export async function apolloSearchProspect(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const response = await axios.post(
      'https://api.apollo.io/v1/mixed_people/search',
      {
        q_organization_domains: extractDomain(company.companyUrl),
        page: 1,
        per_page: 1,
      },
      {
        headers: {
          'Cache-Control': 'no-cache',
          'Content-Type': 'application/json',
          'X-Api-Key': config.apiKey,
        },
        timeout: 20000,
      }
    );
    const person = response.data?.people?.[0];
    if (!person) return null;
    return {
      name: [person.first_name, person.last_name].filter(Boolean).join(' '),
      title: person.title,
      email: person.email,
      phone: person.phone_numbers?.[0]?.raw_number,
      linkedinUrl: person.linkedin_url,
      confidence: 0.9,
      rawResponse: person,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'Apollo API error');
    return null;
  }
}
