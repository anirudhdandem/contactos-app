import axios from 'axios';
import { CompanyToEnrich, EnrichmentContact, APIConfig, extractDomain } from './types';
import { logger } from '../utils/logger';

export async function proxyCurlGetProfile(
  company: CompanyToEnrich,
  config?: APIConfig
): Promise<EnrichmentContact | null> {
  if (!config?.apiKey) return null;
  try {
    const response = await axios.get(
      'https://nubela.co/proxycurl/api/linkedin/company/employee/list',
      {
        params: {
          url: `https://www.linkedin.com/company/${extractDomain(company.companyUrl).split('.')[0]}`,
          page_size: 1,
        },
        headers: { Authorization: `Bearer ${config.apiKey}` },
        timeout: 20000,
      }
    );
    const employee = response.data?.employees?.[0];
    if (!employee) return null;
    return {
      name: employee.name,
      title: employee.title,
      linkedinUrl: employee.profile_url,
      confidence: 0.7,
      rawResponse: employee,
    };
  } catch (err: any) {
    logger.warn({ err: err.message }, 'ProxyCurl API error');
    return null;
  }
}
