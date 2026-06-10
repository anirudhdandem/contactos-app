export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'ContactOS';

// Order matches the waterfall priority used by the backend worker:
// Hunter → Snov → Apollo → Tavily (free web-search fallback).
export const SUPPORTED_SERVICES = [
  'hunter',
  'snov',
  'apollo',
  'tavily',
] as const;

export type SupportedService = (typeof SUPPORTED_SERVICES)[number];

export const SERVICE_LABELS: Record<string, string> = {
  hunter: 'Hunter.io',
  snov: 'Snov.io',
  apollo: 'Apollo.io',
  tavily: 'Tavily',
};

export const SERVICE_DESCRIPTIONS: Record<string, string> = {
  hunter: 'Domain search and email verification',
  snov: 'Email finder and lead generation',
  apollo: 'B2B contact and company database (paid — used last)',
  tavily: 'Web-search fallback (1000 free searches/month) — runs only if Hunter, Snov and Apollo all return nothing',
};

// Where to send the user to sign in / sign up and copy their API key from.
export const SERVICE_LOGIN_URLS: Record<string, string> = {
  hunter: 'https://hunter.io/api-keys',
  snov: 'https://app.snov.io/account#api',
  apollo: 'https://app.apollo.io/#/settings/integrations/api',
  tavily: 'https://app.tavily.com/home',
};

export const DEFAULT_ROLES = [
  'Engineering',
  'Product',
  'Sales',
  'Marketing',
  'Operations',
  'Finance',
  'HR',
  'Executive',
];

export const CAMPAIGN_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  processing: 'Processing',
  complete: 'Complete',
  error: 'Error',
};

export const PAGE_SIZE = 50;
