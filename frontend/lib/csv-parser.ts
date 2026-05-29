import Papa from 'papaparse';

export interface ParsedCsvRow {
  companyName: string;
  companyUrl?: string;
  segment?: string;
  requirement?: string;
}

export interface CsvParseResult {
  rows: ParsedCsvRow[];
  errors: string[];
  rawHeaders: string[];
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

const NAME_KEYS = new Set(['companyname', 'company', 'name']);
const URL_KEYS = new Set(['companyurl', 'url', 'website', 'domain']);
const SEGMENT_KEYS = new Set(['segment', 'category', 'industry']);
const REQUIREMENT_KEYS = new Set(['requirement', 'role', 'title', 'jobtitle', 'persona']);

export function parseCsvFile(file: File): Promise<CsvParseResult> {
  return new Promise((resolve) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const errors: string[] = [];
        const headers = result.meta.fields || [];
        const rows: ParsedCsvRow[] = [];

        const nameField = headers.find((h) => NAME_KEYS.has(normalizeHeader(h)));
        const urlField = headers.find((h) => URL_KEYS.has(normalizeHeader(h)));
        const segmentField = headers.find((h) => SEGMENT_KEYS.has(normalizeHeader(h)));

        if (!nameField) {
          errors.push('CSV must contain a "Company Name" (or similar) column');
        }
        const requirementField = headers.find((h) => REQUIREMENT_KEYS.has(normalizeHeader(h)));

        if (nameField) {
          for (const row of result.data) {
            const name = (row[nameField] || '').trim();
            const url = urlField ? (row[urlField] || '').trim() : '';
            if (!name) continue;
            rows.push({
              companyName: name,
              companyUrl: url || undefined,
              segment: segmentField ? (row[segmentField] || '').trim() : undefined,
              requirement: requirementField ? (row[requirementField] || '').trim() : undefined,
            });
          }
        }

        resolve({ rows, errors, rawHeaders: headers });
      },
      error: (err) => {
        resolve({ rows: [], errors: [err.message], rawHeaders: [] });
      },
    });
  });
}
