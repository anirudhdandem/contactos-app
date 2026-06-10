'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ExternalLink,
  PlayCircle,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/common/Modal';
import { FullPageSpinner } from '@/components/common/Spinner';
import { ProcessingProgress } from '@/components/lookups/ProcessingProgress';
import { SourceBadge } from '@/components/companies/SourceBadge';
import { useFetch } from '@/hooks/useFetch';
import { apiClient, getApiError } from '@/lib/api-client';
import { formatDate, formatRelative, STATUS_STYLES } from '@/lib/utils';
import type { Campaign, Company, Contact } from '@/types';

export default function LookupDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const { data, loading, error, refresh } = useFetch<{ campaign: Campaign }>(
    id ? `/lookups/${id}` : null
  );

  const companiesQ = useFetch<{ companies: Array<Company> }>(
    id ? `/lookups/${id}/companies` : null
  );

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [starting, setStarting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [findingFor, setFindingFor] = useState<Set<string>>(new Set());
  const [contactToDelete, setContactToDelete] = useState<
    | { id: string; companyId: string; label: string }
    | null
  >(null);
  const [deletingContact, setDeletingContact] = useState(false);
  const [urlPromptFor, setUrlPromptFor] = useState<{ id: string; name: string } | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [submittingUrl, setSubmittingUrl] = useState(false);

  if (loading) return <FullPageSpinner />;
  if (error) {
    return (
      <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
        {error}
      </div>
    );
  }
  if (!data?.campaign) return null;

  const c = data.campaign;
  const isPending = c.status === 'pending';
  const showProgress = c.status === 'processing';
  const summary = c.matchSummary;
  const needsExternal = summary
    ? Math.max(0, summary.total_companies - summary.with_contacts_now)
    : 0;

  // Partition companies: deferred bucket (no URL provided in CSV → waiting on
  // the user to supply one) is rendered below the main results table.
  const allCompanies = companiesQ.data?.companies || [];
  const deferredCompanies = allCompanies.filter(
    (co) => co.domain_source === 'pending_user_action'
  );
  const enrichedCompanies = allCompanies.filter(
    (co) => co.domain_source !== 'pending_user_action'
  );

  async function findMore() {
    setStarting(true);
    try {
      const res = await apiClient.post<{
        enqueued: number;
        skipped: number;
        message: string;
      }>(`/lookups/${id}/process`);
      toast.success(res.message);
      refresh();
      companiesQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setStarting(false);
    }
  }

  async function deleteLookup() {
    setDeleting(true);
    try {
      await apiClient.delete(`/lookups/${id}`);
      toast.success('Lookup deleted');
      router.push('/lookups');
    } catch (err) {
      toast.error(getApiError(err));
      setDeleting(false);
    }
  }

  async function extractRemaining() {
    setExtracting(true);
    try {
      const res = await apiClient.post<{ enqueued: number; message: string }>(
        `/lookups/${id}/enrich-remaining`
      );
      toast.success(res.message);
      refresh();
      companiesQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setExtracting(false);
    }
  }

  async function findMoreForCompany(companyId: string, url?: string) {
    setFindingFor((prev) => new Set(prev).add(companyId));
    try {
      const res = await apiClient.post<{ enqueued: number; message: string }>(
        `/lookups/${id}/companies/${companyId}/enrich`,
        url ? { url } : undefined
      );
      toast.success(res.message);
      refresh();
      companiesQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setFindingFor((prev) => {
        const next = new Set(prev);
        next.delete(companyId);
        return next;
      });
    }
  }

  async function submitDeferredUrl() {
    if (!urlPromptFor || !urlInput.trim()) return;
    setSubmittingUrl(true);
    try {
      await findMoreForCompany(urlPromptFor.id, urlInput.trim());
      setUrlPromptFor(null);
      setUrlInput('');
    } finally {
      setSubmittingUrl(false);
    }
  }

  async function confirmDeleteContact() {
    if (!contactToDelete) return;
    setDeletingContact(true);
    try {
      await apiClient.delete(
        `/companies/${contactToDelete.companyId}/contacts/${contactToDelete.id}`
      );
      toast.success('Contact removed. Click "Find more" to search for a replacement.');
      setContactToDelete(null);
      companiesQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setDeletingContact(false);
    }
  }

  return (
    <div className="space-y-6">
      <Link
        href="/lookups"
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to lookups
      </Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-3xl font-semibold text-gray-900">{c.name}</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                STATUS_STYLES[c.status] || STATUS_STYLES.pending
              }`}
            >
              {c.status}
            </span>
          </div>
          {c.description && (
            <p className="text-sm text-gray-500 mt-1.5 max-w-2xl">{c.description}</p>
          )}
          <p className="text-xs text-gray-400 mt-2">
            Created {formatDate(c.created_at)} · {formatRelative(c.created_at)}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isPending && (
            <Button
              onClick={findMore}
              loading={starting}
              leftIcon={<PlayCircle className="w-4 h-4" />}
            >
              {needsExternal > 0
                ? `Find more contacts (${needsExternal})`
                : 'Start processing'}
            </Button>
          )}
          {!isPending && c.status !== 'processing' && (
            <Button
              variant="secondary"
              onClick={extractRemaining}
              loading={extracting}
              leftIcon={<RefreshCw className="w-4 h-4" />}
            >
              Extract remaining
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => setConfirmDelete(true)}
            leftIcon={<Trash2 className="w-4 h-4" />}
          >
            Delete
          </Button>
        </div>
      </div>

      {summary && (
        <div className="grid gap-4 sm:grid-cols-3">
          <SummaryCard
            label="Total companies"
            value={summary.total_companies}
            tone="neutral"
          />
          <SummaryCard
            label="Already in internal DB"
            value={summary.with_contacts_now}
            tone="success"
          />
          <SummaryCard
            label="Need external search"
            value={needsExternal}
            tone={needsExternal > 0 ? 'warning' : 'neutral'}
          />
        </div>
      )}

      {showProgress && <ProcessingProgress campaignId={c.id} onComplete={refresh} />}

      <Card>
        <CardHeader
          title="Companies in this lookup"
          description="Match results from the global internal database."
        />
        {companiesQ.loading ? (
          <FullPageSpinner />
        ) : enrichedCompanies.length === 0 ? (
          <p className="text-sm text-gray-500">
            {deferredCompanies.length > 0
              ? 'All rows are awaiting a URL — see the deferred section below.'
              : 'No companies attached yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto -mx-6">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <Th className="pl-6">Company</Th>
                  <Th>Domain</Th>
                  <Th>Match</Th>
                  <Th>Matched members</Th>
                  <Th className="pr-6 text-right">Actions</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {enrichedCompanies.map((co) => {
                  const hasContacts = (co.contact_count ?? 0) > 0;
                  return (
                    <tr key={co.id}>
                      <td className="px-4 py-3 pl-6">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-lg bg-gray-100 flex items-center justify-center">
                            <Building2 className="w-4 h-4 text-gray-500" />
                          </div>
                          <span className="text-sm font-medium text-gray-900">{co.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">{co.domain || '—'}</td>
                      <td className="px-4 py-3">
                        {hasContacts ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Internal match
                          </span>
                        ) : (
                          <span className="text-xs text-amber-700">Not in DB yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {hasContacts ? (
                          <div className="space-y-1">
                            <span className="inline-flex items-center gap-1.5 text-gray-700">
                              <Users className="w-3.5 h-3.5 text-gray-400" />
                              {co.contact_count ?? 0}
                            </span>
                            <div className="space-y-0.5">
                              {(co.contacts || []).slice(0, 3).map((contact: Contact) => (
                                <div
                                  key={contact.id}
                                  className="group flex items-start gap-1.5 text-xs text-gray-600"
                                >
                                  <div className="flex-1 min-w-0">
                                    <span className="font-medium text-gray-800">
                                      {contact.name || contact.email || 'Unnamed contact'}
                                    </span>
                                    {contact.title && (
                                      <span>
                                        {' · '}
                                        <span className="font-semibold text-gray-900">
                                          {contact.title}
                                        </span>
                                      </span>
                                    )}
                                    {co.requested_role &&
                                      contact.title &&
                                      co.requested_role.toLowerCase() !==
                                        contact.title.toLowerCase() && (
                                        <span className="ml-2 inline-flex items-center rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                                          Requested: {co.requested_role}
                                        </span>
                                      )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setContactToDelete({
                                        id: contact.id,
                                        companyId: co.id,
                                        label:
                                          contact.name ||
                                          contact.email ||
                                          'this contact',
                                      })
                                    }
                                    className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-600 transition-opacity shrink-0 mt-0.5"
                                    title="Remove this contact"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                              {(co.contact_count ?? 0) > 3 && (
                                <div className="text-xs text-gray-500">
                                  +{(co.contact_count ?? 0) - 3} more
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-gray-500">
                            <Users className="w-3.5 h-3.5 text-gray-400" />
                            0
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 pr-6 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => findMoreForCompany(co.id)}
                            disabled={
                              findingFor.has(co.id) || c.status === 'processing'
                            }
                            className="inline-flex items-center gap-1 text-sm text-brand-600 hover:text-brand-700 disabled:opacity-50 disabled:cursor-not-allowed"
                            title="Search for more contacts at this company"
                          >
                            <Search
                              className={`w-3.5 h-3.5 ${
                                findingFor.has(co.id) ? 'animate-spin' : ''
                              }`}
                            />
                            {findingFor.has(co.id) ? 'Finding…' : 'Find more'}
                          </button>
                          <Link
                            href={`/companies/${co.id}`}
                            className="inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900"
                          >
                            View
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {deferredCompanies.length > 0 && (
        <Card>
          <CardHeader
            title={`Companies needing a URL (${deferredCompanies.length})`}
            description="These rows didn't include a website in the CSV. Click Get leads and provide a URL to run the waterfall for that company."
          />
          <div className="overflow-x-auto -mx-6">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <Th className="pl-6">Company</Th>
                  <Th>Segment</Th>
                  <Th className="pr-6 text-right">Actions</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {deferredCompanies.map((co) => (
                  <tr key={co.id}>
                    <td className="px-4 py-3 pl-6">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-amber-50 flex items-center justify-center">
                          <Building2 className="w-4 h-4 text-amber-600" />
                        </div>
                        <span className="text-sm font-medium text-gray-900">{co.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">{co.segment || '—'}</td>
                    <td className="px-4 py-3 pr-6 text-right">
                      <Button
                        size="sm"
                        onClick={() => {
                          setUrlPromptFor({ id: co.id, name: co.name });
                          setUrlInput('');
                        }}
                        disabled={findingFor.has(co.id) || c.status === 'processing'}
                        leftIcon={<Search className="w-3.5 h-3.5" />}
                      >
                        {findingFor.has(co.id) ? 'Finding…' : 'Get leads'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={!!urlPromptFor}
        onClose={() => !submittingUrl && setUrlPromptFor(null)}
        title={urlPromptFor ? `Find leads for ${urlPromptFor.name}` : ''}
      >
        <div className="space-y-4">
          <p className="text-sm text-gray-600">
            Provide the company&apos;s website URL. The waterfall (Hunter → Snov → Apollo) will
            then run against this domain.
          </p>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Website URL</label>
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://example.com"
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter' && urlInput.trim()) submitDeferredUrl();
              }}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              onClick={() => setUrlPromptFor(null)}
              disabled={submittingUrl}
            >
              Cancel
            </Button>
            <Button
              onClick={submitDeferredUrl}
              loading={submittingUrl}
              disabled={!urlInput.trim()}
            >
              Run waterfall
            </Button>
          </div>
        </div>
      </Modal>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Configuration" />
          <dl className="text-sm divide-y divide-gray-100">
            <Row label="Companies in CSV" value={c.csv_row_count.toLocaleString()} />
            <Row
              label="Phone enrichment"
              value={c.phone_numbers_enabled ? 'Enabled' : 'Disabled'}
            />
            {c.completed_at && (
              <Row label="Completed" value={formatDate(c.completed_at, 'PP p')} />
            )}
          </dl>
        </Card>

        <Card>
          <CardHeader title="Role mix" />
          {!c.roleSelections || c.roleSelections.length === 0 ? (
            <p className="text-sm text-gray-500">No roles configured.</p>
          ) : (
            <ul className="text-sm divide-y divide-gray-100">
              {c.roleSelections.map((r) => (
                <li key={r.role} className="flex items-center justify-between py-2.5">
                  <span className="text-gray-700">{r.role}</span>
                  <span className="text-gray-900 font-medium tabular-nums">
                    {r.requested_count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader
            title="Source breakdown"
            description="Contacts grouped by where they came from."
          />
          {!c.sourceBreakdown || Object.keys(c.sourceBreakdown).length === 0 ? (
            <p className="text-sm text-gray-500">No contacts associated yet.</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {Object.entries(c.sourceBreakdown).map(([source, count]) => (
                <div
                  key={source}
                  className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2"
                >
                  <SourceBadge source={source} />
                  <span className="text-sm font-medium text-gray-900 tabular-nums">{count}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => !deleting && setConfirmDelete(false)}
        title="Delete lookup"
        description="This deletes the lookup record. Companies and contacts in the internal database are NOT removed."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmDelete(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button variant="danger" onClick={deleteLookup} loading={deleting}>
              Delete lookup
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600">
          You are about to delete <span className="font-semibold">{c.name}</span>.
        </p>
      </Modal>

      <Modal
        open={!!contactToDelete}
        onClose={() => !deletingContact && setContactToDelete(null)}
        title="Remove contact"
        description="The contact will be removed from your team's database. You can then click 'Find more' for that company to search for a different person."
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setContactToDelete(null)}
              disabled={deletingContact}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={confirmDeleteContact}
              loading={deletingContact}
            >
              Remove contact
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600">
          Remove{' '}
          <span className="font-semibold">
            {contactToDelete?.label || 'this contact'}
          </span>
          ?
        </p>
      </Modal>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 font-medium">{value}</dd>
    </div>
  );
}

function Th({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <th
      scope="col"
      className={`px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-gray-500 ${className}`}
    >
      {children}
    </th>
  );
}

function SummaryCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'neutral' | 'success' | 'warning';
}) {
  const colors = {
    neutral: 'bg-gray-50 text-gray-900',
    success: 'bg-emerald-50 text-emerald-900',
    warning: 'bg-amber-50 text-amber-900',
  } as const;
  const labelColors = {
    neutral: 'text-gray-500',
    success: 'text-emerald-700',
    warning: 'text-amber-700',
  } as const;
  return (
    <div className={`rounded-xl border border-gray-100 px-5 py-4 ${colors[tone]}`}>
      <p className={`text-xs uppercase tracking-wide font-semibold ${labelColors[tone]}`}>
        {label}
      </p>
      <p className="text-3xl font-semibold mt-2 tabular-nums">{value}</p>
    </div>
  );
}
