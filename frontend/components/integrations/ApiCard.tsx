'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ExternalLink,
  KeyRound,
  Plug,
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
import type { Integration } from '@/types';

export function ApiCard({
  integration,
  onConnect,
  onChanged,
}: {
  integration: Integration;
  onConnect: () => void;
  onChanged: () => void;
}) {
  const [toggling, setToggling] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function toggleActive(next: boolean) {
    setToggling(true);
    try {
      await apiClient.patch(`/integrations/${integration.serviceName}`, { isActive: next });
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setToggling(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    try {
      await apiClient.delete(`/integrations/${integration.serviceName}`);
      toast.success(`${SERVICE_LABELS[integration.serviceName] || integration.serviceName} disconnected`);
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setDisconnecting(false);
    }
  }

  async function refreshUsage() {
    setRefreshing(true);
    try {
      await apiClient.post(`/integrations/${integration.serviceName}/refresh`);
      toast.success('Usage refreshed');
      onChanged();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setRefreshing(false);
    }
  }

  const label = SERVICE_LABELS[integration.serviceName] || integration.serviceName;
  const description = SERVICE_DESCRIPTIONS[integration.serviceName];
  const loginUrl = SERVICE_LOGIN_URLS[integration.serviceName];

  const hasCreditInfo =
    integration.creditsRemaining != null ||
    integration.creditsLimit != null ||
    integration.creditsUsed != null;

  return (
    <Card padding="md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-gray-100 text-gray-700 flex items-center justify-center font-semibold shrink-0">
            {label.slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">{label}</p>
            {description && (
              <p className="text-xs text-gray-500 mt-0.5">{description}</p>
            )}
            <div className="mt-2 flex items-center gap-2 text-xs">
              {integration.isConnected ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-gray-500">
                  <Circle className="w-3.5 h-3.5" /> Not connected
                </span>
              )}
              {integration.planName && (
                <span className="text-gray-400">· {integration.planName}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {integration.isConnected && (
        <div className="mt-4 rounded-lg border border-gray-100 bg-gray-50 px-3.5 py-3">
          {hasCreditInfo ? (
            <CreditUsage integration={integration} />
          ) : (
            <p className="text-xs text-gray-500">
              No credit info available from this provider. The key is valid and active.
            </p>
          )}
          {integration.usageRefreshedAt && (
            <p className="text-[11px] text-gray-400 mt-2">
              Updated {formatRelative(integration.usageRefreshedAt)}
            </p>
          )}
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3 pt-4 border-t border-gray-100">
        {integration.isConnected ? (
          <>
            <Toggle
              checked={integration.isActive}
              onChange={toggleActive}
              disabled={toggling}
              label="Active"
            />
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                onClick={refreshUsage}
                loading={refreshing}
                leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                aria-label="Refresh usage"
              >
                Refresh
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={onConnect}
                leftIcon={<KeyRound className="w-3.5 h-3.5" />}
              >
                Rotate
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={disconnect}
                loading={disconnecting}
                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
              >
                Disconnect
              </Button>
            </div>
          </>
        ) : (
          <>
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
              onClick={onConnect}
              leftIcon={<Plug className="w-3.5 h-3.5" />}
              className="ml-auto"
            >
              Connect
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

function CreditUsage({ integration }: { integration: Integration }) {
  const used = integration.creditsUsed ?? null;
  const remaining = integration.creditsRemaining ?? null;
  const limit = integration.creditsLimit ?? null;

  let percent: number | null = null;
  if (limit && used != null) {
    percent = Math.min(100, Math.round((used / limit) * 100));
  } else if (limit && remaining != null) {
    percent = Math.min(100, Math.round(((limit - remaining) / limit) * 100));
  }

  return (
    <div>
      <div className="flex items-center justify-between text-xs text-gray-700">
        <span className="font-medium">
          {remaining != null
            ? `${remaining.toLocaleString()} credits remaining`
            : 'Credits remaining: unknown'}
        </span>
        {used != null && limit != null && (
          <span className="text-gray-500 tabular-nums">
            {used.toLocaleString()} / {limit.toLocaleString()}
          </span>
        )}
        {used != null && limit == null && (
          <span className="text-gray-500 tabular-nums">{used.toLocaleString()} used</span>
        )}
      </div>
      {percent != null && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-gray-200 overflow-hidden">
          <div
            className={
              percent >= 90
                ? 'h-full bg-red-500'
                : percent >= 70
                  ? 'h-full bg-amber-500'
                  : 'h-full bg-brand-500'
            }
            style={{ width: `${percent}%` }}
          />
        </div>
      )}
    </div>
  );
}
