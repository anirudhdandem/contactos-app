'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ArrowLeft, Building2, Search, UploadCloud } from 'lucide-react';
import Link from 'next/link';
import { Card, CardHeader } from '@/components/common/Card';
import { Input } from '@/components/common/Input';
import { Toggle } from '@/components/common/Toggle';
import { Button } from '@/components/common/Button';
import { CsvUploadForm, CsvUploadResult } from '@/components/lookups/CsvUploadForm';
import { RoleSelector, RoleSelection } from '@/components/lookups/RoleSelector';
import { apiClient, getApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import type { Campaign } from '@/types';

type LookupMode = 'csv' | 'single';

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function singleCompanyCsvFile(companyName: string, companyUrl: string, requirement: string): File {
  const headers = ['Company Name', 'Company URL', 'Requirement'];
  const row = [companyName, companyUrl, requirement];
  const csv = [headers, row].map((cells) => cells.map(csvCell).join(',')).join('\n');
  return new File([csv], 'single-company-lookup.csv', { type: 'text/csv' });
}

export default function NewLookupPage() {
  const router = useRouter();
  const [mode, setMode] = useState<LookupMode>('csv');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [csv, setCsv] = useState<CsvUploadResult | null>(null);
  const [singleCompanyName, setSingleCompanyName] = useState('');
  const [singleCompanyUrl, setSingleCompanyUrl] = useState('');
  const [phoneEnabled, setPhoneEnabled] = useState(false);
  const [roles, setRoles] = useState<RoleSelection[]>([{ role: '', requestedCount: 1 }]);
  const [submitting, setSubmitting] = useState(false);

  const cleanRoles = roles
    .map((r) => ({ role: r.role.trim(), requestedCount: r.requestedCount }))
    .filter((r) => r.role && r.requestedCount > 0);

  const resolvedName =
    name.trim() || (mode === 'single' ? `${singleCompanyName.trim()} contact lookup` : '');
  const canSubmit =
    !!resolvedName &&
    (mode === 'csv' ? !!csv && csv.rows.length > 0 : !!singleCompanyName.trim()) &&
    cleanRoles.length > 0 &&
    !submitting;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    try {
      const uploadFile =
        mode === 'csv'
          ? csv!.file
          : singleCompanyCsvFile(
              singleCompanyName.trim(),
              singleCompanyUrl.trim(),
              cleanRoles[0]?.role || ''
            );
      const form = new FormData();
      form.append('csv', uploadFile);
      form.append('name', resolvedName);
      if (description.trim()) form.append('description', description.trim());
      form.append('processingMode', 'custom');
      form.append('phoneNumbersEnabled', String(phoneEnabled));
      form.append('roleSelections', JSON.stringify(cleanRoles));

      const res = await apiClient.post<{ campaign: Campaign }>('/lookups', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      toast.success('Lookup created');
      router.push(`/lookups/${res.campaign.id}`);
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link
        href="/lookups"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to lookups
      </Link>

      <div>
        <h1 className="text-3xl font-semibold text-gray-900">New contact lookup</h1>
        <p className="text-base text-gray-500 mt-2">
          Upload a list or look up one company directly.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1">
          <button
            type="button"
            onClick={() => setMode('csv')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              mode === 'csv'
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <UploadCloud className="w-4 h-4" />
            CSV upload
          </button>
          <button
            type="button"
            onClick={() => setMode('single')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
              mode === 'single'
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <Building2 className="w-4 h-4" />
            Single company
          </button>
        </div>

        <Card>
          <CardHeader title="Details" />
          <div className="space-y-4">
            <Input
              label={mode === 'single' ? 'Lookup name (optional)' : 'Lookup name'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                mode === 'single'
                  ? 'Defaults to company name'
                  : 'Fintech Series A contact lookup'
              }
              required={mode === 'csv'}
            />
            <Input
              label="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Notes about scope, segment, intent…"
            />
          </div>
        </Card>

        {mode === 'csv' ? (
          <Card>
            <CardHeader title="Companies CSV" />
            <CsvUploadForm value={csv} onParsed={setCsv} onClear={() => setCsv(null)} />
          </Card>
        ) : (
          <Card>
            <CardHeader title="Company" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Company name"
                value={singleCompanyName}
                onChange={(e) => setSingleCompanyName(e.target.value)}
                placeholder="Acme Inc."
                required
              />
              <Input
                label="Website or domain (optional)"
                value={singleCompanyUrl}
                onChange={(e) => setSingleCompanyUrl(e.target.value)}
                placeholder="acme.com"
              />
            </div>
          </Card>
        )}

        <Card>
          <CardHeader
            title="Roles to find"
            description="Type the roles you want (free-form) and how many contacts per company."
          />
          <RoleSelector
            selections={roles}
            onChange={setRoles}
            totalRows={mode === 'csv' ? csv?.rows.length : undefined}
          />
        </Card>

        <Card>
          <CardHeader title="Options" />
          <Toggle
            checked={phoneEnabled}
            onChange={setPhoneEnabled}
            label="Include phone enrichment"
            description="Costs more API credits but adds direct phone numbers when available."
          />
        </Card>

        <div className="flex items-center justify-end gap-3">
          <Link href="/lookups">
            <Button variant="secondary" type="button">
              Cancel
            </Button>
          </Link>
          <Button
            type="submit"
            disabled={!canSubmit}
            loading={submitting}
            leftIcon={<Search className="w-4 h-4" />}
          >
            Create lookup
          </Button>
        </div>
      </form>
    </div>
  );
}
