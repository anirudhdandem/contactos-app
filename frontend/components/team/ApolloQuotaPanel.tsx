'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Check, Pencil, Sparkles, X } from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { FullPageSpinner } from '@/components/common/Spinner';
import { useFetch } from '@/hooks/useFetch';
import { apiClient, getApiError } from '@/lib/api-client';

interface TeamQuota {
  userId: string;
  email: string;
  name: string;
  role: 'admin' | 'user';
  quotaLimit: number;
  usedCount: number;
  remaining: number;
  updatedAt: string | null;
}

interface PendingRequest {
  id: string;
  user_id: string;
  email: string;
  name: string;
  requested_amount: number;
  reason: string | null;
  created_at: string;
}

interface QuotasResponse {
  quotas: TeamQuota[];
  pendingRequests: PendingRequest[];
}

/**
 * Admin-only panel surfaced on /team. Lists every member's Apollo phone
 * quota, lets the admin edit it inline, and shows pending "give me more
 * credits" requests with approve/reject buttons.
 *
 * Not gated by role here — the parent only renders this when the viewer is
 * admin. The backend also enforces the admin-only gate on the routes.
 */
export function ApolloQuotaPanel() {
  const { data, loading, error, refresh } = useFetch<QuotasResponse>('/admin/apollo-quotas');

  const [editingFor, setEditingFor] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [savingFor, setSavingFor] = useState<string | null>(null);
  const [decidingFor, setDecidingFor] = useState<string | null>(null);

  function startEdit(q: TeamQuota) {
    setEditingFor(q.userId);
    setEditValue(String(q.quotaLimit));
  }

  async function saveEdit(q: TeamQuota) {
    const next = Number(editValue);
    if (!Number.isFinite(next) || next < 0) {
      toast.error('Enter a non-negative number');
      return;
    }
    setSavingFor(q.userId);
    try {
      await apiClient.patch(`/admin/apollo-quotas/${q.userId}`, { quotaLimit: next });
      toast.success(`${q.name} quota set to ${next}`);
      setEditingFor(null);
      refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSavingFor(null);
    }
  }

  async function decide(req: PendingRequest, decision: 'approved' | 'rejected') {
    setDecidingFor(req.id);
    try {
      await apiClient.post(
        `/admin/apollo-quota-requests/${req.id}/decide`,
        { decision }
      );
      toast.success(decision === 'approved' ? 'Request approved' : 'Request rejected');
      refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setDecidingFor(null);
    }
  }

  if (loading) return <FullPageSpinner />;
  if (error) {
    return (
      <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {data?.pendingRequests && data.pendingRequests.length > 0 && (
        <Card>
          <CardHeader
            title={`Pending credit requests (${data.pendingRequests.length})`}
            description="Users asking for more Apollo phone reveal credits. Approving adds to their existing limit."
          />
          <ul className="divide-y divide-gray-100">
            {data.pendingRequests.map((r) => (
              <li key={r.id} className="py-3 flex items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-gray-900">
                    {r.name}{' '}
                    <span className="text-gray-500 font-normal">· {r.email}</span>
                  </p>
                  <p className="text-sm text-gray-700 mt-0.5">
                    Wants <strong>+{r.requested_amount}</strong> credits
                  </p>
                  {r.reason && (
                    <p className="text-xs text-gray-500 mt-1 italic">&ldquo;{r.reason}&rdquo;</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => decide(r, 'approved')}
                    loading={decidingFor === r.id}
                    leftIcon={<Check className="w-3.5 h-3.5" />}
                  >
                    Approve
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => decide(r, 'rejected')}
                    disabled={decidingFor === r.id}
                    leftIcon={<X className="w-3.5 h-3.5" />}
                  >
                    Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader
          title="Apollo phone-reveal quotas"
          description="Each team member has a per-user quota on the shared paid Apollo key. Disconnecting and reconnecting the key does NOT reset these counters."
        />
        <div className="overflow-x-auto -mx-6">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <Th className="pl-6">Member</Th>
                <Th>Role</Th>
                <Th>Used / Limit</Th>
                <Th>Remaining</Th>
                <Th className="pr-6 text-right">Limit</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {(data?.quotas || []).map((q) => {
                const editing = editingFor === q.userId;
                const pct = q.quotaLimit > 0 ? (q.usedCount / q.quotaLimit) * 100 : 0;
                return (
                  <tr key={q.userId}>
                    <td className="px-4 py-3 pl-6">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-500" />
                        <div>
                          <p className="text-sm font-medium text-gray-900">{q.name}</p>
                          <p className="text-xs text-gray-500">{q.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-600">{q.role}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 tabular-nums">
                      <div className="flex items-center gap-2">
                        <span>
                          {q.usedCount} / {q.quotaLimit}
                        </span>
                        <div className="h-1.5 w-20 rounded-full bg-gray-100 overflow-hidden">
                          <div
                            className={`h-full ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm tabular-nums">
                      <span
                        className={
                          q.remaining === 0
                            ? 'text-red-700 font-medium'
                            : 'text-gray-700'
                        }
                      >
                        {q.remaining}
                      </span>
                    </td>
                    <td className="px-4 py-3 pr-6 text-right">
                      {editing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0}
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="w-20 rounded border border-gray-300 px-2 py-1 text-xs text-right focus:border-brand-500 focus:outline-none focus:ring-1 focus:ring-brand-500"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => saveEdit(q)}
                            disabled={savingFor === q.userId}
                            className="inline-flex items-center justify-center rounded bg-brand-600 text-white p-1 hover:bg-brand-700 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFor(null)}
                            className="inline-flex items-center justify-center rounded text-gray-400 hover:text-gray-600 p-1"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(q)}
                          className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-700"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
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
