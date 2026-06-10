export const QUEUES = {
  LEAD_ENRICHMENT: 'lead-enrichment-queue',
} as const;

// Order here matches the waterfall priority in api-integrations/waterfall.ts:
// Hunter (cheapest) → Snov → Apollo (paid) → Tavily (free web-search fallback,
// 1000 searches/month per team account).
export const SUPPORTED_SERVICES = [
  'hunter',
  'snov',
  'apollo',
  'tavily',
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
