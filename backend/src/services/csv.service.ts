import Papa from 'papaparse';

// ---------------------------------------------------------------------------
// Public interfaces
// ---------------------------------------------------------------------------

export interface ParsedCompany {
  companyName: string;
  companyUrl?: string;
  segment?: string;
  requirement?: string;
}

export interface ParsedCompanyWithContact extends ParsedCompany {
  contactName?: string;
  contactTitle?: string;
  contactEmail?: string;
  contactPhone?: string;
  contactLinkedinUrl?: string;
}

/**
 * A smart-parsed row that keeps ALL original columns as `originalRow` so we
 * can round-trip the CSV: import → enrich → export in the same shape.
 */
export interface SmartParsedRow extends ParsedCompanyWithContact {
  /** Every column from the original CSV row, verbatim. */
  originalRow: Record<string, string>;
}

// ---------------------------------------------------------------------------
// Column-classification engine
// ---------------------------------------------------------------------------

/** Semantic categories we care about. */
type ColumnSemantic =
  | 'company_name'
  | 'company_url'
  | 'segment'
  | 'requirement'
  | 'contact_name'
  | 'contact_title'
  | 'contact_email'
  | 'contact_phone'
  | 'contact_linkedin';

/**
 * Each rule is a list of patterns tested against the *lowercased, trimmed*
 * column header.  Order matters: the first match wins.
 *
 * Patterns are checked with `header.includes(pattern)` so partial matches
 * work (e.g. "linkedin" matches "LinkedIn 1" and "LinkedIn URL").
 */
const CLASSIFICATION_RULES: Array<{ semantic: ColumnSemantic; patterns: string[] }> = [
  // ── contact fields (checked BEFORE company to avoid "Company Name" eating "Contact Name") ──
  { semantic: 'contact_email',    patterns: ['email id', 'email_id', 'email address', 'email_address', 'work email', 'work_email', 'email'] },
  { semantic: 'contact_linkedin', patterns: ['linkedin'] },
  { semantic: 'contact_phone',    patterns: ['mobile', 'phone number', 'phone_number', 'phone', 'telephone', 'tel'] },
  { semantic: 'contact_title',    patterns: ['designation', 'job title', 'job_title', 'title', 'position', 'role'] },
  { semantic: 'contact_name',     patterns: ['contact name', 'contact_name', 'full name', 'full_name', 'person name', 'person_name', 'spoc', 'contact'] },

  // ── company fields ──
  { semantic: 'company_name',     patterns: ['company name', 'company_name', 'company', 'organization', 'organisation', 'firm', 'name'] },
  { semantic: 'company_url',      patterns: ['company url', 'company_url', 'website', 'domain', 'url'] },
  { semantic: 'segment',          patterns: ['segment', 'category', 'industry', 'sector', 'vertical'] },
  { semantic: 'requirement',      patterns: ['requirement', 'looking for', 'need'] },
];

/**
 * Strips trailing numeric suffixes like " 1", " 2", "_3" etc. so we can
 * group numbered contact columns together.
 *
 * "Contact Name 1" → { base: "contact name", index: 1 }
 * "Email"          → { base: "email", index: 0 }
 */
function parseColumnIndex(header: string): { base: string; index: number } {
  const match = header.match(/^(.+?)[\s_]*(\d+)$/);
  if (match) {
    return { base: match[1].trim().toLowerCase(), index: parseInt(match[2], 10) };
  }
  return { base: header.toLowerCase(), index: 0 };
}

interface ColumnClassification {
  /** Original header as it appears in the CSV. */
  header: string;
  /** Detected semantic meaning, or null if unrecognised. */
  semantic: ColumnSemantic | null;
  /**
   * Contact-group index (1-based) for numbered contact columns.
   * 0 means "not part of a numbered group" (single contact column).
   */
  contactGroup: number;
}

/**
 * Classify every column header in the CSV.
 *
 * The classifier is order-aware:
 * - Once a semantic is assigned to a *non-numbered* column, later columns
 *   with the same semantic are silently ignored (first wins).
 * - Numbered columns (e.g. "Email ID 1", "Email ID 2") are allowed to
 *   repeat – each gets a different `contactGroup`.
 */
function classifyColumns(headers: string[]): ColumnClassification[] {
  const usedSemantics = new Set<string>();
  const results: ColumnClassification[] = [];

  for (const header of headers) {
    const { base, index } = parseColumnIndex(header);
    let matched: ColumnSemantic | null = null;

    // Pass 1: check for exact match (higher confidence)
    for (const rule of CLASSIFICATION_RULES) {
      if (rule.patterns.includes(base)) {
        matched = rule.semantic;
        break;
      }
    }

    // Pass 2: fall back to substring/includes match
    if (!matched) {
      for (const rule of CLASSIFICATION_RULES) {
        for (const pattern of rule.patterns) {
          if (base.includes(pattern)) {
            matched = rule.semantic;
            break;
          }
        }
        if (matched) break;
      }
    }

    // Deduplicate un-numbered columns: only the first hit per semantic wins
    if (matched && index === 0) {
      const key = matched;
      if (usedSemantics.has(key)) {
        matched = null; // demote to unrecognised
      } else {
        usedSemantics.add(key);
      }
    }

    results.push({ header, semantic: matched, contactGroup: index });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Smart CSV parser
// ---------------------------------------------------------------------------

/**
 * Intelligently parse any CSV file.
 *
 * - Auto-detects which columns map to company name, URL, contact info, etc.
 * - Handles numbered multi-contact columns (Contact Name 1 … 5) by
 *   expanding each into a separate `SmartParsedRow`.
 * - Preserves all original columns verbatim in `originalRow` for round-trip
 *   export.
 *
 * Returns one row per (company × contact).  Companies with zero contacts
 * still emit one row.
 */
export function smartParseCSV(csvContent: string | Buffer): {
  rows: SmartParsedRow[];
  headers: string[];
  classifications: ColumnClassification[];
} {
  const content = typeof csvContent === 'string' ? csvContent : csvContent.toString();
  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  if (result.errors.length > 0) {
    // A single-column CSV trips Papa's "UndetectableDelimiter" warning even
    // though parsing succeeded — that's expected (no delimiter needed) and
    // must not block the upload. Only treat structural errors as fatal.
    const fatal = result.errors.find(
      (e) =>
        (e.type === 'Delimiter' || e.type === 'Quotes') &&
        e.code !== 'UndetectableDelimiter'
    );
    if (fatal) throw new Error(`CSV parsing error: ${fatal.message}`);
  }

  const headers = result.meta.fields || [];
  const classifications = classifyColumns(headers);

  // Production rule: the CSV must contain a column that maps to company_url
  // (website / domain / url / company url / company_url). Individual cells
  // may be blank — those rows are routed to the user-action bucket — but a
  // CSV with no URL column at all is rejected at upload time.
  const hasUrlColumn = classifications.some((c) => c.semantic === 'company_url');
  if (!hasUrlColumn) {
    throw new Error(
      'CSV is missing a website/URL column. Add a column named "Website", "Domain", "URL", or "Company URL" (cells may be blank for individual rows).'
    );
  }

  // Determine the highest contact-group index to know how many contact
  // "slots" exist per row.
  const contactSemantics: ColumnSemantic[] = [
    'contact_name', 'contact_title', 'contact_email', 'contact_phone', 'contact_linkedin',
  ];
  const maxGroupIndex = classifications
    .filter((c) => c.semantic && contactSemantics.includes(c.semantic))
    .reduce((max, c) => Math.max(max, c.contactGroup), 0);

  // Pre-build lookup maps for fast access
  const companyNameCol = classifications.find((c) => c.semantic === 'company_name')?.header;
  const companyUrlCol  = classifications.find((c) => c.semantic === 'company_url')?.header;
  const segmentCol     = classifications.find((c) => c.semantic === 'segment')?.header;
  const requirementCol = classifications.find((c) => c.semantic === 'requirement')?.header;

  // Build per-group contact column maps
  // group 0 = un-numbered single columns, groups 1+ = numbered
  type GroupContactCols = {
    name?: string; title?: string; email?: string; phone?: string; linkedin?: string;
  };
  const contactColsByGroup = new Map<number, GroupContactCols>();
  for (const cls of classifications) {
    if (!cls.semantic || !contactSemantics.includes(cls.semantic)) continue;
    const g = cls.contactGroup;
    if (!contactColsByGroup.has(g)) contactColsByGroup.set(g, {});
    const bag = contactColsByGroup.get(g)!;
    const short = cls.semantic.replace('contact_', '') as keyof GroupContactCols;
    if (!bag[short]) bag[short] = cls.header;
  }

  const rows: SmartParsedRow[] = [];

  for (const rawRow of result.data) {
    const companyName = (companyNameCol ? rawRow[companyNameCol] : '')?.trim() || '';
    if (!companyName) continue; // skip rows without a company name

    const baseRow: Omit<SmartParsedRow, 'contactName' | 'contactTitle' | 'contactEmail' | 'contactPhone' | 'contactLinkedinUrl'> = {
      companyName,
      companyUrl: companyUrlCol ? rawRow[companyUrlCol]?.trim() || undefined : undefined,
      segment: segmentCol ? rawRow[segmentCol]?.trim() || undefined : undefined,
      requirement: requirementCol ? rawRow[requirementCol]?.trim() || undefined : undefined,
      originalRow: { ...rawRow },
    };

    // If there are multi-contact groups (1, 2, 3, …), expand each group
    // into a separate row.
    if (maxGroupIndex > 0) {
      let emittedAny = false;
      for (let g = 1; g <= maxGroupIndex; g++) {
        const cols = contactColsByGroup.get(g);
        if (!cols) continue;
        const contactName     = cols.name     ? rawRow[cols.name]?.trim()     || '' : '';
        const contactEmail    = cols.email    ? rawRow[cols.email]?.trim()    || '' : '';
        const contactPhone    = cols.phone    ? rawRow[cols.phone]?.trim()    || '' : '';
        const contactLinkedin = cols.linkedin ? rawRow[cols.linkedin]?.trim() || '' : '';
        const contactTitle    = cols.title    ? rawRow[cols.title]?.trim()    || '' : '';

        // Only emit if the contact slot has at least *some* data
        if (contactName || contactEmail || contactPhone || contactLinkedin) {
          rows.push({
            ...baseRow,
            contactName: contactName || undefined,
            contactTitle: contactTitle || undefined,
            contactEmail: contactEmail || undefined,
            contactPhone: contactPhone || undefined,
            contactLinkedinUrl: contactLinkedin || undefined,
          });
          emittedAny = true;
        }
      }
      // If no numbered contact had data, still emit one row for the company
      if (!emittedAny) {
        // Also check group-0 (un-numbered) contacts
        const g0 = contactColsByGroup.get(0);
        rows.push({
          ...baseRow,
          contactName: g0?.name ? rawRow[g0.name]?.trim() || undefined : undefined,
          contactTitle: g0?.title ? rawRow[g0.title]?.trim() || undefined : undefined,
          contactEmail: g0?.email ? rawRow[g0.email]?.trim() || undefined : undefined,
          contactPhone: g0?.phone ? rawRow[g0.phone]?.trim() || undefined : undefined,
          contactLinkedinUrl: g0?.linkedin ? rawRow[g0.linkedin]?.trim() || undefined : undefined,
        });
      }
    } else {
      // Single-contact mode (group 0 only)
      const g0 = contactColsByGroup.get(0);
      rows.push({
        ...baseRow,
        contactName: g0?.name ? rawRow[g0.name]?.trim() || undefined : undefined,
        contactTitle: g0?.title ? rawRow[g0.title]?.trim() || undefined : undefined,
        contactEmail: g0?.email ? rawRow[g0.email]?.trim() || undefined : undefined,
        contactPhone: g0?.phone ? rawRow[g0.phone]?.trim() || undefined : undefined,
        contactLinkedinUrl: g0?.linkedin ? rawRow[g0.linkedin]?.trim() || undefined : undefined,
      });
    }
  }

  return { rows, headers, classifications };
}

// ---------------------------------------------------------------------------
// Convenience wrappers (backwards-compatible)
// ---------------------------------------------------------------------------

/**
 * Parse a CSV and return just the company list (used for campaign creation).
 * Wraps `smartParseCSV` to stay backwards-compatible.
 */
export function parseCSV(csvContent: string | Buffer): ParsedCompany[] {
  const { rows } = smartParseCSV(csvContent);

  // Deduplicate by companyName (multiple contacts → one company entry)
  const seen = new Set<string>();
  return rows
    .filter((r) => {
      const key = r.companyName.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((r) => ({
      companyName: r.companyName,
      companyUrl: r.companyUrl,
      segment: r.segment,
      requirement: r.requirement,
    }));
}

/**
 * Parse a CSV that may contain both company info and contact info per row.
 * Wraps `smartParseCSV` to stay backwards-compatible with the internal-DB
 * upload flow.
 */
export function parseCompaniesAndContactsCSV(
  csvContent: string | Buffer
): ParsedCompanyWithContact[] {
  const { rows } = smartParseCSV(csvContent);
  return rows.map((r) => ({
    companyName: r.companyName,
    companyUrl: r.companyUrl,
    segment: r.segment,
    contactName: r.contactName,
    contactTitle: r.contactTitle,
    contactEmail: r.contactEmail,
    contactPhone: r.contactPhone,
    contactLinkedinUrl: r.contactLinkedinUrl,
  }));
}

// ---------------------------------------------------------------------------
// Export: leads → CSV
// ---------------------------------------------------------------------------

export function leadsToCSV(
  leads: Array<{
    company_name: string;
    email?: string | null;
    phone?: string | null;
    linkedin_url?: string | null;
    contact_name?: string | null;
    contact_title?: string | null;
    source_api: string;
    assigned_to_role?: string | null;
  }>
): string {
  const headers = ['Company', 'Contact', 'Title', 'Email', 'Phone', 'LinkedIn', 'Source', 'Role'];
  const rows = leads.map((l) => [
    l.company_name,
    l.contact_name || '',
    l.contact_title || '',
    l.email || '',
    l.phone || '',
    l.linkedin_url || '',
    l.source_api,
    l.assigned_to_role || '',
  ]);
  return [headers, ...rows]
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

// ---------------------------------------------------------------------------
// Export: enriched contacts merged back into the ORIGINAL CSV format
// ---------------------------------------------------------------------------

interface EnrichedContact {
  contact_name?: string | null;
  contact_title?: string | null;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  source_api?: string;
}

/**
 * Reconstruct a CSV in the original format with enriched contacts merged in.
 *
 * For every company in the original CSV we output the original row, then
 * append up to N contact columns (Contact Name 1, Email 1, …).
 *
 * @param originalHeaders  The header list from the uploaded CSV.
 * @param originalRows     The raw original rows (one per company).
 * @param contactsByCompany Map of lowercase company name → array of enriched contacts.
 * @param maxContacts       How many contact "slots" to reserve in the output.
 */
export function mergeEnrichedCSV(
  originalHeaders: string[],
  originalRows: Record<string, string>[],
  contactsByCompany: Map<string, EnrichedContact[]>,
  maxContacts: number = 3,
): string {
  // Build output headers: original columns + enriched contact columns
  const contactHeaders: string[] = [];
  for (let i = 1; i <= maxContacts; i++) {
    contactHeaders.push(
      `Contact Name ${i}`,
      `Designation ${i}`,
      `Email ${i}`,
      `Phone ${i}`,
      `LinkedIn ${i}`,
      `Source ${i}`,
    );
  }
  const allHeaders = [...originalHeaders, ...contactHeaders];

  const outputRows: string[][] = [allHeaders];

  for (const row of originalRows) {
    const companyName = findCompanyNameInRow(row, originalHeaders);
    const contacts = contactsByCompany.get(companyName.toLowerCase()) || [];
    const originalCells = originalHeaders.map((h) => row[h] || '');

    // Append enriched contact slots
    const contactCells: string[] = [];
    for (let i = 0; i < maxContacts; i++) {
      const c = contacts[i];
      contactCells.push(
        c?.contact_name || '',
        c?.contact_title || '',
        c?.email || '',
        c?.phone || '',
        c?.linkedin_url || '',
        c?.source_api || '',
      );
    }

    outputRows.push([...originalCells, ...contactCells]);
  }

  return outputRows
    .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

export interface CompanyExportRow {
  name: string;
  domain?: string | null;
  url?: string | null;
  contacts: Array<{
    name?: string | null;
    title?: string | null;
    email?: string | null;
    phone?: string | null;
    linkedin_url?: string | null;
  }>;
}

/**
 * Serialize companies into a vertical, per-company block format that opens
 * cleanly in Excel/Sheets without horizontal scrolling:
 *
 *   Company,Paytm Money
 *   Domain,paytmmoney.com
 *   URL,https://paytmmoney.com
 *
 *   Contacts
 *   Name,Title,Email,Phone,LinkedIn
 *   Manoj Reddy,Product Manager,manoj@…,+91 …,linkedin.com/…
 *   …
 *
 *   <blank row>
 *   Company,SCRIPBOX
 *   …
 *
 * Each company is a self-contained block. No max-contact-count padding, so
 * companies with one contact don't drag a 10-column row from the
 * highest-contact company in the export.
 */
export function companiesToCSV(rows: CompanyExportRow[]): string {
  const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const line = (cells: unknown[]) => cells.map(escape).join(',');

  const blocks: string[][] = [];

  for (const row of rows) {
    const block: string[] = [];
    block.push(line(['Company', row.name || '']));
    block.push(line(['Domain', row.domain || '']));
    block.push(line(['URL', row.url || '']));
    block.push('');

    if (row.contacts.length === 0) {
      block.push(line(['Contacts']));
      block.push(line(['(none)']));
    } else {
      block.push(line(['Contacts']));
      block.push(line(['Name', 'Title', 'Email', 'Phone', 'LinkedIn']));
      for (const c of row.contacts) {
        block.push(
          line([
            c?.name || '',
            c?.title || '',
            c?.email || '',
            c?.phone || '',
            c?.linkedin_url || '',
          ])
        );
      }
    }

    blocks.push(block);
  }

  // Two blank lines between companies = one obvious break in spreadsheet apps.
  return blocks.map((b) => b.join('\n')).join('\n\n\n');
}

/**
 * Extract the company name from a raw row by finding the first header that
 * looks like a company-name column.
 */
function findCompanyNameInRow(row: Record<string, string>, headers: string[]): string {
  const classifications = classifyColumns(headers);
  const nameCol = classifications.find((c) => c.semantic === 'company_name');
  if (nameCol) return (row[nameCol.header] || '').trim();
  // Fallback: first non-empty column
  for (const h of headers) {
    if (row[h]?.trim()) return row[h].trim();
  }
  return '';
}
