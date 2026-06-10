'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Building2, ExternalLink, Search, Upload, Eye, RefreshCw, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { Input } from '@/components/common/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { FullPageSpinner } from '@/components/common/Spinner';
import { useFetch } from '@/hooks/useFetch';
import { apiClient, getApiError } from '@/lib/api-client';
import { PAGE_SIZE } from '@/lib/constants';
import type { Company } from '@/types';

interface CompaniesResponse {
  companies: Company[];
  total: number;
  limit: number;
  offset: number;
}

type FilterType = 'all' | 'has_contacts' | 'no_contacts' | 'recently_verified' | 'needs_refresh';

export default function CompaniesPage() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [page, setPage] = useState(0);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setPage(0);
  }, [debounced, filter]);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (debounced.trim()) p.set('search', debounced.trim());
    
    if (filter === 'has_contacts') p.set('has_contacts', 'true');
    if (filter === 'no_contacts') p.set('has_contacts', 'false');
    if (filter === 'recently_verified') p.set('recently_verified', 'true');
    if (filter === 'needs_refresh') p.set('needs_refresh', 'true');

    p.set('limit', String(PAGE_SIZE));
    p.set('offset', String(page * PAGE_SIZE));
    return p.toString();
  }, [debounced, filter, page]);

  const { data, loading, error } = useFetch<CompaniesResponse>(
    `/companies?${query}`,
    [query]
  );

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleRowClick = (id: string) => {
    router.push(`/companies/${id}`);
  };

  const handleExport = (e: React.MouseEvent, _id: string) => {
    e.stopPropagation();
    alert('Export functionality coming soon!');
  };

  const handleReEnrich = (e: React.MouseEvent, _id: string) => {
    e.stopPropagation();
    alert('Re-enrich functionality coming soon!');
  };

  async function handleDownloadCSV() {
    setDownloading(true);
    try {
      // Build the same query the table uses, minus pagination.
      const p = new URLSearchParams();
      if (debounced.trim()) p.set('search', debounced.trim());
      if (filter === 'has_contacts') p.set('has_contacts', 'true');
      if (filter === 'no_contacts') p.set('has_contacts', 'false');
      if (filter === 'recently_verified') p.set('recently_verified', 'true');
      if (filter === 'needs_refresh') p.set('needs_refresh', 'true');

      const blob = await apiClient.get<Blob>(`/companies/export?${p.toString()}`, {
        responseType: 'blob',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `companies_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success('CSV downloaded');
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Companies</h1>
          <p className="text-base text-gray-500 mt-2">
            {total.toLocaleString()} companies in the shared internal database.
          </p>
        </div>
        <Button
          onClick={handleDownloadCSV}
          loading={downloading}
          disabled={total === 0}
          leftIcon={<Download className="w-4 h-4" />}
        >
          Download CSV
        </Button>
      </div>

      <Card padding="md">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
          <div className="flex-1 min-w-[280px]">
            <Input
              placeholder="Search company name or domain…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              leftIcon={<Search className="w-4 h-4" />}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { value: 'all', label: 'All Companies' },
                { value: 'has_contacts', label: 'Has Contacts' },
                { value: 'no_contacts', label: 'No Contacts' },
                { value: 'recently_verified', label: 'Recently Verified' },
                { value: 'needs_refresh', label: 'Needs Refresh' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                onClick={() => setFilter(opt.value as FilterType)}
                className={`px-3 py-1.5 text-sm font-medium rounded-full transition-colors ${
                  filter === opt.value
                    ? 'bg-brand-100 text-brand-700'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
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
          title="No companies found"
          description={
            filter === 'all' && !debounced 
              ? "Upload a CSV of your existing companies to seed the internal database, or run a lookup to discover new ones."
              : "Try adjusting your search or filters."
          }
          action={
            filter === 'all' && !debounced ? (
              <Link href="/database">
                <Button leftIcon={<Upload className="w-4 h-4" />}>Upload to database</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto border border-gray-200 rounded-xl bg-white">
            <table className="min-w-full divide-y divide-gray-200 group">
              <thead className="bg-gray-50">
                <tr>
                  <Th>Company</Th>
                  <Th>Domain</Th>
                  <Th>Contacts</Th>
                  <Th>Roles Available</Th>
                  <Th>Source Mix</Th>
                  <Th>Freshness</Th>
                  <Th><span className="sr-only">Actions</span></Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {data!.companies.map((c) => (
                  <tr 
                    key={c.id} 
                    className="hover:bg-gray-50 cursor-pointer group/row relative transition-colors"
                    onClick={() => handleRowClick(c.id)}
                  >
                    <td className="px-4 py-4 text-sm font-medium text-gray-900">
                      {c.name}
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-600">
                      {c.url ? (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:text-brand-600"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {c.domain || c.url}
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        c.domain || '—'
                      )}
                    </td>
                    <td className="px-4 py-4 text-sm">
                      <span className="inline-flex items-center gap-1.5 font-medium text-gray-900">
                        {c.contact_count ?? 0}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-sm text-gray-600 max-w-[200px] truncate">
                      {c.roles && c.roles.length > 0 ? (
                        <span className="capitalize">{c.roles.join(', ')}</span>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-sm font-mono text-gray-600">
                      {c.contact_count ? (
                        <div className="flex items-center gap-3">
                          <span className="flex items-center gap-1.5" title="Internal">
                            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                            <span className="font-medium text-gray-700">{c.internal_count}</span>
                          </span>
                          <span className="flex items-center gap-1.5" title="External">
                            <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                            <span className="font-medium text-gray-700">{c.external_count}</span>
                          </span>
                        </div>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-sm whitespace-nowrap">
                      {(() => {
                        if (!c.contact_count) return <span className="text-gray-400">—</span>;
                        let colorClass = 'bg-red-500';
                        let label = 'Stale';
                        if (c.last_verified_at) {
                          const diffDays = (new Date().getTime() - new Date(c.last_verified_at).getTime()) / (1000 * 3600 * 24);
                          if (diffDays <= 30) {
                            colorClass = 'bg-emerald-500';
                            label = 'Fresh';
                          } else if (diffDays <= 90) {
                            colorClass = 'bg-amber-500';
                            label = 'Aging';
                          }
                        }
                        return (
                          <span className="flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${colorClass}`}></span>
                            <span className="text-gray-600">{label}</span>
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <div className="opacity-0 group-hover/row:opacity-100 flex items-center justify-end gap-1 transition-opacity">
                        <button
                          className="p-1.5 text-gray-400 hover:text-gray-900 hover:bg-gray-100 rounded-md transition-colors"
                          title="View Contacts"
                          onClick={(e) => { e.stopPropagation(); handleRowClick(c.id); }}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          className="p-1.5 text-gray-400 hover:text-brand-600 hover:bg-brand-50 rounded-md transition-colors"
                          title="Re-Enrich"
                          onClick={(e) => handleReEnrich(e, c.id)}
                        >
                          <RefreshCw className="w-4 h-4" />
                        </button>
                        <button
                          className="p-1.5 text-gray-400 hover:text-green-600 hover:bg-green-50 rounded-md transition-colors"
                          title="Export"
                          onClick={(e) => handleExport(e, c.id)}
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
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
      className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500 bg-gray-50/50"
    >
      {children}
    </th>
  );
}
