import Papa from 'papaparse';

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

function pick(row: Record<string, string>, keys: string[]): string | undefined {
  for (const k of keys) {
    if (row[k] && row[k].trim()) return row[k].trim();
  }
  return undefined;
}

/** Parse a CSV that may contain both company info and contact info per row. */
export function parseCompaniesAndContactsCSV(
  csvContent: string | Buffer
): ParsedCompanyWithContact[] {
  const content = typeof csvContent === 'string' ? csvContent : csvContent.toString();
  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  return result.data
    .map((row) => ({
      companyName:
        pick(row, ['Company Name', 'company_name', 'Company', 'company', 'Name', 'name']) || '',
      companyUrl:
        pick(row, [
          'Company URL',
          'company_url',
          'URL',
          'url',
          'Website',
          'website',
          'Domain',
          'domain',
        ]),
      segment: pick(row, ['Segment', 'segment', 'Category', 'category', 'Industry', 'industry']),
      contactName: pick(row, [
        'Contact Name',
        'contact_name',
        'Full Name',
        'full_name',
        'Name (Contact)',
      ]),
      contactTitle: pick(row, ['Title', 'title', 'Job Title', 'job_title', 'Position', 'position']),
      contactEmail: pick(row, ['Email', 'email', 'Work Email', 'work_email']),
      contactPhone: pick(row, ['Phone', 'phone', 'Phone Number', 'phone_number', 'Mobile']),
      contactLinkedinUrl: pick(row, ['LinkedIn', 'linkedin', 'LinkedIn URL', 'linkedin_url']),
    }))
    .filter((c) => c.companyName);
}

export function parseCSV(csvContent: string | Buffer): ParsedCompany[] {
  const content = typeof csvContent === 'string' ? csvContent : csvContent.toString();

  const result = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });

  if (result.errors.length > 0) {
    const fatal = result.errors.find((e) => e.type === 'Delimiter' || e.type === 'Quotes');
    if (fatal) throw new Error(`CSV parsing error: ${fatal.message}`);
  }

  return result.data
    .map((row) => ({
      companyName:
        row['Company Name'] || row['company_name'] || row['Company'] || row['company'] || '',
      companyUrl:
        row['Company URL'] || row['company_url'] || row['URL'] || row['url'] || row['Website'] || '',
      segment: row['Segment'] || row['segment'] || undefined,
      requirement:
        row['Requirement'] ||
        row['requirement'] ||
        row['Role'] ||
        row['role'] ||
        row['Title'] ||
        row['title'] ||
        undefined,
    }))
    .filter((c) => c.companyName);
}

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
