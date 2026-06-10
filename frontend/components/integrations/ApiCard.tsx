'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Toggle } from '@/components/common/Toggle';
import { apiClient, getApiError } from '@/lib/api-client';
import {
  SERVICE_DESCRIPTIONS,
  SERVICE_LABELS,
  SERVICE_LOGIN_URLS,
} from '@/lib/constants';
import { formatRelative } from '@/lib/utils';
import type { CredentialSlot, ServiceIntegration } from '@/types';

export function ApiCard({
  service,
  onAddKey,
  onChanged,
}: {
  service: ServiceIntegration;
  onAddKey: () => void;
  onChanged: () => void;
}) {
  const label = SERVICE_LABELS[service.serviceName] || service.serviceName;
  const description = SERVICE_DESCRIPTIONS[service.serviceName];
  const loginUrl = SERVICE_LOGIN_URLS[service.serviceName];
  const hasKeys = service.keys.length > 0;

  return (
    <Card padding="md">
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-11 h-11 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center font-semibold shrink-0">
          {label.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{label}</p>
          {description && (
            <p className="text-xs text-gray-500 mt-0.5">{description}</p>
          )}
          <p className="text-xs text-gray-500 mt-1.5">
            {hasKeys
              ? `${service.keys.length} key${service.keys.length === 1 ? '' : 's'} connected`
              : 'No keys connected'}
          </p>
        </div>
      </div>

      {hasKeys && (
        <ul className="mt-4 space-y-2">
          {service.keys.map((key) => (
            <KeyRow key={key.id} keyRow={key} onChanged={onChanged} />
          ))}
        </ul>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 pt-4 border-t border-gray-100">
        {loginUrl && (
          <a
            href={loginUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-brand-600"
          >
            Get an API key
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
        <Button
          size="sm"
          onClick={onAddKey}
          leftIcon={hasKeys ? <Plus className="w-3.5 h-3.5" /> : <Plug className="w-3.5 h-3.5" />}
          className="ml-auto"
        >
          {hasKeys ? 'Add another key' : 'Connect'}
        </Button>
      </div>
    </Card>
  );
}

function KeyRow({ keyRow, onChanged }: { keyRow: CredentialSlot; onChanged: () => void }) {
  const [toggling, setToggling] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function toggle(next: boolean) {
    setToggling(true);
    try {
      await apiClient.patch(`/integrations/credentials/${keyRow.id}`, { isActive: next });
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setToggling(false);
    }
  }

  async function remove() {
    if (!confirm(`Remove key for ${keyRow.accountEmail}?`)) return;
    setRemoving(true);
    try {
      await apiClient.delete(`/integrations/credentials/${keyRow.id}`);
      toast.success('Key removed');
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setRemoving(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await apiClient.post(`/integrations/credentials/${keyRow.id}/refresh`);
      toast.success('Usage refreshed');
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setRefreshing(false);
    }
  }

  const remaining = keyRow.creditsRemaining ?? null;
  const limit = keyRow.creditsLimit ?? null;
  const used = keyRow.creditsUsed ?? null;

  return (
    <li className="rounded-lg border border-gray-100 bg-gray-50 px-3 py-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-gray-900 truncate">{keyRow.accountEmail}</p>
          <div className="mt-1 flex items-center gap-2 text-[11px]">
            {keyRow.exhaustedAt ? (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <AlertTriangle className="w-3 h-3" /> Credits exhausted
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <CheckCircle2 className="w-3 h-3" /> Active
              </span>
            )}
            {keyRow.planName && (
              <span className="text-gray-400">· {keyRow.planName}</span>
            )}
          </div>
          {remaining != null ? (
            <p className="mt-1 text-[11px] text-gray-600 tabular-nums">
              {remaining.toLocaleString()} credits remaining
              {used != null && limit != null && (
                <span className="text-gray-400">
                  {' '}
                  ({used.toLocaleString()}/{limit.toLocaleString()} used)
                </span>
              )}
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-gray-500">Credits: unknown</p>
          )}
          {keyRow.usageRefreshedAt && (
            <p className="text-[10px] text-gray-400 mt-0.5">
              Updated {formatRelative(keyRow.usageRefreshedAt)}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <Toggle
            checked={keyRow.isActive}
            onChange={toggle}
            disabled={toggling}
            label=""
          />
        </div>
      </div>
      <div className="mt-2 flex items-center gap-1 justify-end">
        <Button
          variant="ghost"
          size="sm"
          onClick={refresh}
          loading={refreshing}
          leftIcon={<RefreshCw className="w-3 h-3" />}
        >
          Refresh
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={remove}
          loading={removing}
          leftIcon={<Trash2 className="w-3 h-3" />}
        >
          Remove
        </Button>
      </div>
    </li>
  );
}
