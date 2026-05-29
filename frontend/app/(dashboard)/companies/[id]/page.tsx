'use client';

import { useParams } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  ExternalLink,
  Linkedin,
  Mail,
  Phone,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { FullPageSpinner } from '@/components/common/Spinner';
import { EmptyState } from '@/components/common/EmptyState';
import { SourceBadge } from '@/components/companies/SourceBadge';
import { useFetch } from '@/hooks/useFetch';
import { formatDate } from '@/lib/utils';
import type { Company } from '@/types';

export default function CompanyDetailPage() {
  const params = useParams<{ id: string }>();
  const { data, loading, error } = useFetch<{ company: Company }>(
    params.id ? `/companies/${params.id}` : null
  );

  if (loading) return <FullPageSpinner />;
  if (error) {
    return (
      <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
        {error}
      </div>
    );
  }
  if (!data?.company) return null;

  const c = data.company;
  const contacts = c.contacts || [];

  return (
    <div className="space-y-6 max-w-5xl">
      <Link
        href="/companies"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to companies
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="flex items-start gap-4">
          <div className="w-14 h-14 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0">
            <Building2 className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-3xl font-semibold text-gray-900">{c.name}</h1>
            {c.url && (
              <a
                href={c.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm text-brand-600 hover:text-brand-700 mt-1"
              >
                {c.url}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Details" />
          <dl className="text-sm divide-y divide-gray-100">
            <Row label="Domain" value={c.domain || '—'} />
            <Row label="Segment" value={c.segment || '—'} />
            <Row label="Industry" value={c.industry || '—'} />
            <Row label="Added" value={formatDate(c.created_at)} />
            <Row label="Updated" value={formatDate(c.updated_at)} />
          </dl>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title={`Contacts (${contacts.length})`}
            description="Everyone we've found at this company so far."
          />
          {contacts.length === 0 ? (
            <EmptyState
              icon={<Mail className="w-5 h-5" />}
              title="No contacts yet"
              description="Run a lookup that includes this company to find contacts."
            />
          ) : (
            <ul className="divide-y divide-gray-100">
              {contacts.map((ct) => (
                <li key={ct.id} className="py-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-semibold text-gray-900">
                          {ct.name || ct.email || '(unnamed)'}
                        </p>
                        <SourceBadge source={ct.source_api} />
                      </div>
                      {ct.title && (
                        <p className="text-sm text-gray-500 mt-0.5">{ct.title}</p>
                      )}
                      <div className="flex flex-wrap gap-4 mt-2 text-sm">
                        {ct.email && (
                          <a
                            href={`mailto:${ct.email}`}
                            className="inline-flex items-center gap-1 text-brand-600 hover:text-brand-700"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {ct.email}
                          </a>
                        )}
                        {ct.phone && (
                          <span className="inline-flex items-center gap-1 text-gray-700">
                            <Phone className="w-3.5 h-3.5 text-gray-400" />
                            {ct.phone}
                          </span>
                        )}
                        {ct.linkedin_url && (
                          <a
                            href={ct.linkedin_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-gray-700 hover:text-brand-600"
                          >
                            <Linkedin className="w-3.5 h-3.5" />
                            LinkedIn
                          </a>
                        )}
                      </div>
                    </div>
                    {ct.confidence_score != null && (
                      <span className="text-xs text-gray-500 shrink-0">
                        {Math.round((ct.confidence_score ?? 0) * 100)}% confidence
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 font-medium text-right">{value}</dd>
    </div>
  );
}
