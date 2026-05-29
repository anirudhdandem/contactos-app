'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, ExternalLink, Search, Upload, Users } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { Input } from '@/components/common/Input';
import { Toggle } from '@/components/common/Toggle';
import { EmptyState } from '@/components/common/EmptyState';
import { FullPageSpinner } from '@/components/common/Spinner';
import { useFetch } from '@/hooks/useFetch';
import { formatRelative } from '@/lib/utils';
import { PAGE_SIZE } from '@/lib/constants';
import type { Company } from '@/types';

interface CompaniesResponse {
  companies: Company[];
  total: number;
  limit: number;
  offset: number;
}

export default function CompaniesPage() {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [hasContacts, setHasContacts] = useState(false);
  const [page, setPage] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(0);
  }, [debounced, hasContacts]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (debounced.trim()) p.set('search', debounced.trim());
    if (hasContacts) p.set('has_contacts', 'true');
    p.set('limit', String(PAGE_SIZE));
    p.set('offset', String(page * PAGE_SIZE));
    return p.toString();
  }, [debounced, hasContacts, page]);

  const { data, loading, error } = useFetch<CompaniesResponse>(
    `/companies?${query}`,
    [query]
  );

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Companies</h1>
          <p className="text-base text-gray-500 mt-2">
            {total.toLocaleString()} companies in the shared internal database.
          </p>
        </div>
        <Link href="/database">
          <Button variant="secondary" leftIcon={<Upload className="w-4 h-4" />}>
            Upload to database
          </Button>
        </Link>
      </div>

      <Card padding="md">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex-1 min-w-[280px]">
            <Input
              placeholder="Search company name or domain…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search className="w-4 h-4" />}
            />
          </div>
          <Toggle
            checked={hasContacts}
            onChange={setHasContacts}
            label="Only with contacts"
          />
        </div>
      </Card>

      {loading ? (
        <FullPageSpinner />
      ) : error ? (
        <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : (data?.companies?.length ?? 0) === 0 ? (
        <EmptyState
          icon={<Building2 className="w-5 h-5" />}
          title="No companies yet"
          description="Upload a CSV of your existing companies to seed the internal database, or run a lookup to discover new ones."
          action={
            <Link href="/database">
              <Button leftIcon={<Upload className="w-4 h-4" />}>Upload to database</Button>
            </Link>
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto border border-gray-200 rounded-xl bg-white">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <Th>Company</Th>
                  <Th>Domain</Th>
                  <Th>Segment</Th>
                  <Th>Contacts</Th>
                  <Th>Updated</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {data!.companies.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <Link
                        href={`/companies/${c.id}`}
                        className="text-sm font-medium text-gray-900 hover:text-brand-600"
                      >
                        {c.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">
                      {c.url ? (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:text-brand-600"
                        >
                          {c.domain || c.url}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        c.domain || '—'
                      )}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">{c.segment || '—'}</td>
                    <td className="px-4 py-3 text-sm">
                      <span className="inline-flex items-center gap-1.5 text-gray-700">
                        <Users className="w-3.5 h-3.5 text-gray-400" />
                        {c.contact_count ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-gray-500">
                      {formatRelative(c.updated_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {total > PAGE_SIZE && (
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>
                Page {page + 1} of {pages} · {total.toLocaleString()} companies
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page + 1 >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th
      scope="col"
      className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500"
    >
      {children}
    </th>
  );
}
