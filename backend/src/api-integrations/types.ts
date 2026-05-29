export interface CompanyToEnrich {
  companyName: string;
  companyUrl: string;
  segment?: string;
}

export interface EnrichmentContact {
  name?: string;
  title?: string;
  email?: string;
  phone?: string;
  linkedinUrl?: string;
  confidence?: number;
  rawResponse?: any;
}

export interface APIConfig {
  apiKey: string;
  isActive: boolean;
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
