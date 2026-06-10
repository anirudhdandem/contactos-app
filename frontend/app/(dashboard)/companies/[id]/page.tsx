'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import toast from 'react-hot-toast';
import {
  ArrowLeft,
  Building2,
  Check,
  ExternalLink,
  Linkedin,
  Mail,
  Phone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { FullPageSpinner } from '@/components/common/Spinner';
import { EmptyState } from '@/components/common/EmptyState';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { SourceBadge } from '@/components/companies/SourceBadge';
import { useFetch } from '@/hooks/useFetch';
import { apiClient, getApiError } from '@/lib/api-client';
import { formatDate } from '@/lib/utils';
import type { Company, Contact } from '@/types';

interface QuotaInfo {
  userId: string;
  quotaLimit: number;
  usedCount: number;
  remaining: number;
}

interface QuotaRequest {
  id: string;
  user_id: string;
  requested_amount: number;
  reason: string | null;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
}

export default function CompanyDetailPage() {
  const params = useParams<{ id: string }>();
  const { data, loading, error, refresh } = useFetch<{ company: Company }>(
    params.id ? `/companies/${params.id}` : null
  );
  // Per-user Apollo phone-credit quota. Surfaced near the yellow button so
  // the user can see how many reveals they have left before pressing it.
  const quotaQ = useFetch<{ quota: QuotaInfo; requests: QuotaRequest[] }>('/me/apollo-quota');

  const [extractingFor, setExtractingFor] = useState<string | null>(null);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestAmount, setRequestAmount] = useState('10');
  const [requestReason, setRequestReason] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  // When the user clicks "Find phone", we flip into a per-contact inline
  // paste mode and remember what they've typed so far. Map keyed by
  // contact.id so multiple contacts can be in this mode at once.
  const [phonePasteMode, setPhonePasteMode] = useState<Record<string, string>>({});
  const [savingPhoneFor, setSavingPhoneFor] = useState<string | null>(null);
  const [apolloFetchingFor, setApolloFetchingFor] = useState<string | null>(null);
  // Latest paste-mode contact, used by the focus/visibility handler to figure
  // out where to drop a clipboard-detected phone. ref because the focus
  // handler is registered once and shouldn't re-bind on every keystroke.
  const lastFindFor = useRef<string | null>(null);
  const lastClipboardSeen = useRef<string>('');

  const tryAutoPasteFromClipboard = useCallback(async () => {
    const contactId = lastFindFor.current;
    if (!contactId) return;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) return;

    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch {
      // Permission denied / no transient activation. Silent — the user can
      // still paste manually with Ctrl+V, the input is already focused.
      return;
    }
    if (!text || text === lastClipboardSeen.current) return;

    // Phone heuristic: ≥7 digits anywhere, mostly digits / + / spaces /
    // dashes / parens. Lets us ignore most random clipboard content (URLs,
    // names, big text blobs) without being so strict we miss formats like
    // "+91 98765 43210" or "(555) 123-4567 ext. 4".
    const cleaned = text.trim();
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 16) return;
    if (!/^[+()\d\s\-./extEXT]+$/.test(cleaned)) return;

    lastClipboardSeen.current = text;
    setPhonePasteMode((prev) => {
      if (prev[contactId] === undefined) return prev; // mode was closed
      if (prev[contactId]?.trim()) return prev; // user already typed something
      return { ...prev, [contactId]: cleaned };
    });
    toast.success('Phone detected from clipboard — review and save');
  }, []);

  // Listen for tab-focus / visibility regain. When the LinkedIn tab is
  // closed (or the user Cmd-Tabs back), we get a focus/visibilitychange
  // event — that's our chance to grab whatever the Apollo / PipiLeads
  // extension just copied.
  useEffect(() => {
    const onFocus = () => {
      // Some browsers grant clipboard read only with a fresh user gesture;
      // try anyway and silently bail if it fails.
      void tryAutoPasteFromClipboard();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onFocus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tryAutoPasteFromClipboard]);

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

  // Hide any discovered title we already have a contact for — substring
  // match in either direction, so "Product Manager" hides "Product Manager
  // - Growth & Marketing" and vice-versa.
  const existingTitlesLc = contacts
    .map((ct) => (ct.title || '').toLowerCase().trim())
    .filter(Boolean);
  const availableTitles = (c.discovered_titles || []).filter((t) => {
    const tl = t.toLowerCase().trim();
    if (!tl) return false;
    return !existingTitlesLc.some((e) => e.includes(tl) || tl.includes(e));
  });

  async function extractRole(role: string) {
    if (!c.enrichable_via_lookup_id) {
      toast.error(
        'No lookup found for this company yet. Run a lookup that includes it first.'
      );
      return;
    }
    setExtractingFor(role);
    try {
      const res = await apiClient.post<{ message: string }>(
        `/lookups/${c.enrichable_via_lookup_id}/companies/${c.id}/enrich`,
        { role }
      );
      toast.success(res.message);
      refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setExtractingFor(null);
    }
  }

  function startFindPhone(ct: Contact) {
    // Open LinkedIn in a new tab so the Apollo / PipiLeads Chrome extension
    // can activate on the profile page. We can't auto-click the extension
    // (browser sandbox), so we just hand the user the page and an input.
    if (ct.linkedin_url) {
      window.open(ct.linkedin_url, '_blank', 'noopener,noreferrer');
    }
    lastFindFor.current = ct.id;
    // Snapshot what's already in the clipboard so we don't re-fill if the
    // user had something phone-shaped copied before they clicked Find phone.
    lastClipboardSeen.current = '';
    if (navigator.clipboard?.readText) {
      navigator.clipboard
        .readText()
        .then((t) => {
          lastClipboardSeen.current = t || '';
        })
        .catch(() => {});
    }
    setPhonePasteMode((prev) => ({ ...prev, [ct.id]: '' }));
  }

  async function savePhone(ct: Contact) {
    const value = (phonePasteMode[ct.id] || '').trim();
    if (!value) {
      toast.error('Paste the phone number first');
      return;
    }
    setSavingPhoneFor(ct.id);
    try {
      await apiClient.patch(`/companies/${c.id}/contacts/${ct.id}/phone`, {
        phone: value,
      });
      toast.success('Phone saved');
      setPhonePasteMode((prev) => {
        const next = { ...prev };
        delete next[ct.id];
        return next;
      });
      if (lastFindFor.current === ct.id) lastFindFor.current = null;
      refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSavingPhoneFor(null);
    }
  }

  function cancelFindPhone(ct: Contact) {
    setPhonePasteMode((prev) => {
      const next = { ...prev };
      delete next[ct.id];
      return next;
    });
    if (lastFindFor.current === ct.id) lastFindFor.current = null;
  }

  async function fetchPhoneViaApollo(ct: Contact) {
    setApolloFetchingFor(ct.id);
    try {
      const res = await apiClient.post<{
        phone: string | null;
        message: string;
        quota?: { used: number; limit: number; remaining: number };
      }>(`/companies/${c.id}/contacts/${ct.id}/phone/apollo`);
      if (res.phone) toast.success(res.message);
      else toast.error(res.message || 'No contact found');
      // The server returns the user's updated quota inline; refresh either
      // way (success spent a credit, quota-exhausted reply has the latest
      // counters).
      refresh();
      quotaQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setApolloFetchingFor(null);
    }
  }

  async function submitQuotaRequest() {
    const amount = Number(requestAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter a number greater than 0');
      return;
    }
    setSubmittingRequest(true);
    try {
      const res = await apiClient.post<{ message: string }>(
        '/me/apollo-quota/request',
        { requestedAmount: amount, reason: requestReason.trim() || undefined }
      );
      toast.success(res.message);
      setRequestModalOpen(false);
      setRequestReason('');
      quotaQ.refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSubmittingRequest(false);
    }
  }

  const myQuota = quotaQ.data?.quota;
  const myPendingReq = (quotaQ.data?.requests || []).find(
    (r) => r.status === 'pending'
  );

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
              {contacts.map((ct) => {
                const inPasteMode = phonePasteMode[ct.id] !== undefined;
                return (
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
                          {ct.phone ? (
                            <span className="inline-flex items-center gap-1 text-gray-700">
                              <Phone className="w-3.5 h-3.5 text-gray-400" />
                              {ct.phone}
                            </span>
                          ) : inPasteMode ? (
                            <span className="inline-flex items-center gap-1.5">
                              <input
                                type="tel"
                                autoFocus
                                value={phonePasteMode[ct.id]}
                                onChange={(e) =>
                                  setPhonePasteMode((prev) => ({
                                    ...prev,
                                    [ct.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') savePhone(ct);
                                  else if (e.key === 'Escape') cancelFindPhone(ct);
                                }}
                                placeholder="Paste phone from LinkedIn extension"
                                className="rounded border border-gray-300 px-2 py-1 text-xs w-56 focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  lastFindFor.current = ct.id;
                                  lastClipboardSeen.current = '';
                                  void tryAutoPasteFromClipboard();
                                }}
                                className="inline-flex items-center gap-1 rounded border border-gray-300 text-gray-600 px-2 py-1 text-xs font-medium hover:bg-gray-50"
                                title="Paste from clipboard (use if auto-detect didn't fire)"
                              >
                                Paste
                              </button>
                              <button
                                type="button"
                                onClick={() => savePhone(ct)}
                                disabled={savingPhoneFor === ct.id}
                                className="inline-flex items-center gap-1 rounded bg-brand-600 text-white px-2 py-1 text-xs font-medium hover:bg-brand-700 disabled:opacity-50"
                                title="Save"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => cancelFindPhone(ct)}
                                className="inline-flex items-center gap-1 text-gray-400 hover:text-gray-600 text-xs"
                                title="Cancel"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                              {ct.linkedin_url && (
                                <a
                                  href={`https://chromewebstore.google.com/detail/email-finder-%E2%80%93-pipileads/djcaeemfjldjebbpmcehpigaidchngof`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[11px] text-gray-500 hover:text-brand-600 underline"
                                  title="If Apollo didn't reveal it, try PipiLeads on the same LinkedIn page"
                                >
                                  Try PipiLeads
                                </a>
                              )}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startFindPhone(ct)}
                                disabled={!ct.linkedin_url}
                                className="inline-flex items-center gap-1 rounded border border-brand-200 bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed"
                                title={
                                  ct.linkedin_url
                                    ? 'Opens the LinkedIn profile so you can reveal the number with the Apollo / PipiLeads Chrome extension, then paste it back'
                                    : 'No LinkedIn URL on this contact'
                                }
                              >
                                <Phone className="w-3 h-3" /> Find phone
                              </button>
                              {(() => {
                                const exhausted =
                                  !!myQuota && myQuota.remaining <= 0;
                                return (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => fetchPhoneViaApollo(ct)}
                                      disabled={
                                        apolloFetchingFor === ct.id || exhausted
                                      }
                                      className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-200 disabled:opacity-50 disabled:cursor-not-allowed"
                                      title={
                                        exhausted
                                          ? 'Quota exhausted. Request more credits.'
                                          : 'Spend 1 of your Apollo phone credits to fetch the number via the paid API'
                                      }
                                    >
                                      <Sparkles className="w-3 h-3" />
                                      {apolloFetchingFor === ct.id
                                        ? 'Fetching…'
                                        : 'Get via Apollo API'}
                                      {myQuota && (
                                        <span className="text-[10px] text-amber-700 ml-1">
                                          ({myQuota.remaining}/{myQuota.quotaLimit})
                                        </span>
                                      )}
                                    </button>
                                    {exhausted && (
                                      <button
                                        type="button"
                                        onClick={() => setRequestModalOpen(true)}
                                        disabled={!!myPendingReq}
                                        className="text-[11px] text-amber-700 underline hover:text-amber-900 disabled:opacity-60"
                                        title={
                                          myPendingReq
                                            ? 'You already have a pending request'
                                            : 'Ask the admin for more credits'
                                        }
                                      >
                                        {myPendingReq
                                          ? 'Request pending'
                                          : 'Request more'}
                                      </button>
                                    )}
                                  </>
                                );
                              })()}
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
                );
              })}
            </ul>
          )}
        </Card>

        {availableTitles.length > 0 && (
          <Card className="lg:col-span-3">
            <CardHeader
              title={`Other roles available at this company (${availableTitles.length})`}
              description="Titles the waterfall observed at this company. Click one to extract that contact via Hunter → Snov → Apollo → Tavily."
            />
            {!c.enrichable_via_lookup_id && (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded px-2 py-1.5 mb-3">
                This company isn&apos;t tied to a lookup yet — extraction is disabled.
                Add it to a lookup first.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {availableTitles.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => extractRole(t)}
                  disabled={
                    !c.enrichable_via_lookup_id || extractingFor !== null
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed"
                  title={`Extract a contact for "${t}"`}
                >
                  <Users className="w-3 h-3" />
                  {t}
                  {extractingFor === t && (
                    <span className="text-[10px] text-brand-500">extracting…</span>
                  )}
                </button>
              ))}
            </div>
          </Card>
        )}
      </div>

      <Modal
        open={requestModalOpen}
        onClose={() => !submittingRequest && setRequestModalOpen(false)}
        title="Request more Apollo phone credits"
        description={
          myQuota
            ? `You've used ${myQuota.usedCount} of ${myQuota.quotaLimit}. The admin will review your request.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setRequestModalOpen(false)}
              disabled={submittingRequest}
            >
              Cancel
            </Button>
            <Button onClick={submitQuotaRequest} loading={submittingRequest}>
              Send request
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="How many credits do you need?"
            type="number"
            min={1}
            max={1000}
            value={requestAmount}
            onChange={(e) => setRequestAmount(e.target.value)}
            autoFocus
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Reason (optional)
            </label>
            <textarea
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
              placeholder="What are these credits for?"
              rows={3}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
          </div>
        </div>
      </Modal>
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
