const COMPANY_SUFFIXES = new Set([
  'inc',
  'incorporated',
  'llc',
  'ltd',
  'limited',
  'corp',
  'corporation',
  'co',
  'company',
  'pvt',
  'private',
  'plc',
]);

const TITLE_ALIASES: Record<string, string> = {
  'chief technology officer': 'cto',
  'chief technical officer': 'cto',
  'chief executive officer': 'ceo',
  'chief financial officer': 'cfo',
  'chief operating officer': 'coo',
  'chief marketing officer': 'cmo',
  'vice president': 'vp',
  'product mgr': 'product manager',
  pm: 'product manager',
};

function compact(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function normalizeCompanyName(value?: string | null): string {
  if (!value) return '';
  const tokens = compact(value)
    .split(' ')
    .filter((token) => token && !COMPANY_SUFFIXES.has(token));
  return tokens.join(' ');
}

export function normalizeTitle(value?: string | null): string {
  if (!value) return '';
  const normalized = compact(value);
  return TITLE_ALIASES[normalized] || normalized;
}

/**
 * Strict substring match: the requested role phrase must appear inside the
 * actual title (case-insensitive). "Product Manager" matches "Senior Product
 * Manager" but NOT "Sales Manager" or a bare "VP". The waterfall relies on
 * this to refuse fallback decision-makers when a specific role was asked for.
 *
 * We also strip a trailing "s" from the last word so a user who types
 * "Product Managers" still matches "Product Manager" titles. "any" / empty
 * requestedRole matches anything.
 */
export function matchesRole(requestedRole: string, actualRole: string): boolean {
  if (!actualRole) return false;
  const req = (requestedRole || '').toLowerCase().trim();
  if (!req || req === 'any') return true;
  const act = actualRole.toLowerCase();
  if (act.includes(req)) return true;
  // Plural → singular: strip trailing "s" on the last token so the user can
  // search "Product Managers" and still hit "Senior Product Manager".
  const singularized = req.replace(/(\w{3,})s\b/, '$1');
  if (singularized !== req && act.includes(singularized)) return true;
  // Also try the alias-normalized form so "vp" matches "vice president …".
  const reqNorm = normalizeTitle(requestedRole);
  if (reqNorm && reqNorm !== req && act.includes(reqNorm)) return true;
  return false;
}

