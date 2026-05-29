export const QUEUES = {
  LEAD_ENRICHMENT: 'lead-enrichment-queue',
} as const;

// Order here matches the waterfall priority in api-integrations/waterfall.ts.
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
