'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { DatabaseZap, FileText, Upload, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { apiClient, getApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';

interface UploadResult {
  rowsProcessed: number;
  companiesCreated: number;
  companiesUpdated: number;
  contactsCreated: number;
  contactsUpdated: number;
  skipped: number;
}

export default function InternalDbPage() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [dragOver, setDragOver] = useState(false);

  function pick(f: File) {
    setResult(null);
    setFile(f);
  }

  async function submit() {
    if (!file) return;
    setUploading(true);
    setResult(null);
    try {
      const form = new FormData();
      form.append('csv', file);
      const res = await apiClient.post<UploadResult>('/companies/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setResult(res);
      toast.success(
        `${res.companiesCreated} new companies, ${res.contactsCreated} new contacts added`
      );
      setFile(null);
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Internal database</h1>
        <p className="text-base text-gray-500 mt-2">
          Upload your existing companies and contacts so future lookups can match against them and
          skip external API credits.
        </p>
      </div>

      <Card>
        <CardHeader
          title="Upload a CSV"
          description="One row per (company, contact). Accepted column names are flexible — see below."
        />

        {file ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">{file.name}</p>
                <p className="text-xs text-gray-500">{(file.size / 1024).toFixed(1)} KB</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setFile(null)}
              className="text-gray-400 hover:text-gray-600"
              aria-label="Remove file"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) pick(f);
            }}
            className={cn(
              'flex flex-col items-center justify-center border-2 border-dashed rounded-xl px-6 py-10 cursor-pointer transition-colors',
              dragOver
                ? 'border-brand-400 bg-brand-50'
                : 'border-gray-200 hover:border-brand-300 hover:bg-gray-50'
            )}
          >
            <div className="w-11 h-11 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center mb-3">
              <Upload className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-gray-800">
              Drop your CSV here or click to upload
            </p>
            <p className="text-xs text-gray-500 mt-1">
              Required: company_name. Optional: company_url, contact_name, title, email, phone,
              linkedin_url, segment.
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) pick(f);
                e.target.value = '';
              }}
            />
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-3">
          <Button
            disabled={!file}
            loading={uploading}
            onClick={submit}
            leftIcon={<DatabaseZap className="w-4 h-4" />}
          >
            Import into database
          </Button>
        </div>
      </Card>

      {result && (
        <Card>
          <CardHeader title="Last upload result" />
          <dl className="text-sm divide-y divide-gray-100">
            <Row label="Rows processed" value={result.rowsProcessed} />
            <Row label="New companies" value={result.companiesCreated} />
            <Row label="Updated companies" value={result.companiesUpdated} />
            <Row label="New contacts" value={result.contactsCreated} />
            <Row label="Updated contacts" value={result.contactsUpdated} />
            {result.skipped > 0 && (
              <Row
                label="Skipped (missing name)"
                value={<span className="text-amber-700">{result.skipped}</span>}
              />
            )}
          </dl>
          <div className="mt-4">
            <Link
              href="/companies"
              className="text-sm font-medium text-brand-600 hover:text-brand-700"
            >
              View companies →
            </Link>
          </div>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Column reference"
          description="Any of these header names work (case-insensitive, with or without spaces)."
        />
        <div className="grid gap-3 sm:grid-cols-2 text-sm">
          <Field name="Company name" aliases="company_name, Company, Name" required />
          <Field name="Company URL" aliases="company_url, URL, Website, Domain" />
          <Field name="Segment" aliases="segment, category, industry" />
          <Field name="Contact name" aliases="contact_name, Full Name" />
          <Field name="Title" aliases="title, job_title, Position" />
          <Field name="Email" aliases="email, work_email" />
          <Field name="Phone" aliases="phone, phone_number, Mobile" />
          <Field name="LinkedIn URL" aliases="linkedin, linkedin_url" />
        </div>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function Field({
  name,
  aliases,
  required,
}: {
  name: string;
  aliases: string;
  required?: boolean;
}) {
  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2">
      <p className="text-sm font-medium text-gray-900 flex items-center gap-2">
        {name}
        {required && (
          <span className="text-[10px] uppercase tracking-wide text-red-600 font-semibold">
            required
          </span>
        )}
      </p>
      <p className="text-xs text-gray-500 mt-0.5">aliases: {aliases}</p>
    </div>
  );
}
