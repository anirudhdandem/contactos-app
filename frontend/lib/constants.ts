export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || 'ContactOS';

// Order here matches the waterfall priority used by the backend worker.
export const SUPPORTED_SERVICES = [
  'hunter',
  'snov',
  'proxycurl',
  'lusha',
  'datagma',
  'skrapp',
  'apollo',
  'prospeo',
] as const;

export type SupportedService = (typeof SUPPORTED_SERVICES)[number];

export const SERVICE_LABELS: Record<string, string> = {
  hunter: 'Hunter.io',
  snov: 'Snov.io',
  proxycurl: 'ProxyCurl',
  lusha: 'Lusha',
  datagma: 'Datagma',
  skrapp: 'Skrapp.io',
  apollo: 'Apollo.io',
  prospeo: 'Prospeo',
};

export const SERVICE_DESCRIPTIONS: Record<string, string> = {
  hunter: 'Domain search and email verification',
  snov: 'Email finder and lead generation',
  proxycurl: 'LinkedIn data enrichment',
  lusha: 'B2B contact data with phone numbers',
  datagma: 'Email and company enrichment gateway',
  skrapp: 'Email finder by domain or full name',
  apollo: 'B2B contact and company database',
  prospeo: 'Verified email finder with free API access',
};

// Where to send the user to sign in / sign up and copy their API key from.
export const SERVICE_LOGIN_URLS: Record<string, string> = {
  hunter: 'https://hunter.io/api-keys',
  snov: 'https://app.snov.io/account#api',
  proxycurl: 'https://nubela.co/proxycurl/dashboard',
  lusha: 'https://dashboard.lusha.com/api',
  datagma: 'https://datagma.com/app/account/api',
  skrapp: 'https://skrapp.io/app#/api',
  apollo: 'https://app.apollo.io/#/settings/integrations/api',
  prospeo: 'https://app.prospeo.io/api',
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
