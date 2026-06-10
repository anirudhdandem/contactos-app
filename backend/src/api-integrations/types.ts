export interface CompanyToEnrich {
  id?: string;
  companyName: string;
  companyUrl: string;
  segment?: string;
  requestedRole?: string;
}

export interface ApolloUsage {
  searchCalls: number;
  matchCalls: number;
  emailCreditsConsumed: number;
  phoneCreditsConsumed: number;
}

export interface EnrichmentContact {
  name?: string;
  title?: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  confidence?: number;
  rawResponse?: any;
  apolloUsage?: ApolloUsage;
}

export interface APIConfig {
  apiKey: string;
  isActive: boolean;
}

/**
 * Thrown by provider integrations when the provider signals that the API key's
 * credits are exhausted (e.g. Hunter 451 usage_exceeded, Apollo 402, Snov
 * "limit reached"). The waterfall catches it, marks the key exhausted in the
 * DB, and rotates to the next key for the same provider.
 */
export class CreditsExhaustedError extends Error {
  constructor(public service: string, public detail?: string) {
    super(`${service} credits exhausted${detail ? `: ${detail}` : ''}`);
    this.name = 'CreditsExhaustedError';
  }
}

export function extractDomain(url: string): string {
  if (!url) return '';
  try {
    const normalized = url.startsWith('http') ? url : `https://${url}`;
    const u = new URL(normalized);
    return u.hostname.replace(/^www\./, '');
  } catch {
    return url.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  }
}
