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
