'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/common/Card';
import { apiClient, getApiError } from '@/lib/api-client';
import { cn } from '@/lib/utils';
import type { CampaignProgress } from '@/types';

const TERMINAL = new Set(['complete', 'failed']);

export function ProcessingProgress({
  campaignId,
  initial,
  onComplete,
}: {
  campaignId: string;
  initial?: CampaignProgress | null;
  onComplete?: () => void;
}) {
  const [progress, setProgress] = useState<CampaignProgress | null>(initial || null);
  const [error, setError] = useState<string | null>(null);
  const [logs, setLogs] = useState<{ id: number; message: string; type: string }[]>([]);
  const completedNotified = useRef(false);
  const logsEndRef = useRef<HTMLDivElement>(null);

  // Stash latest onComplete in a ref so the polling effect only depends on campaignId.
  const onCompleteRef = useRef(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function poll() {
      try {
        const res = await apiClient.get<{ progress: CampaignProgress | null }>(
          `/lookups/${campaignId}/progress`
        );
        if (cancelled) return;
        if (res.progress) {
          setProgress(res.progress);
          if (TERMINAL.has(res.progress.status)) {
            if (!completedNotified.current) {
              completedNotified.current = true;
              onCompleteRef.current?.();
            }
            return; // stop polling forever
          }
        }
      } catch (err) {
        if (!cancelled) setError(getApiError(err));
      }
      if (!cancelled) timer = setTimeout(poll, 3000);
    }

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [campaignId]);

  useEffect(() => {
    let es: EventSource | null = null;
    
    // Auto-scroll logs
    if (logsEndRef.current) {
      logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
    
    if (!es) {
      const url = `${process.env.NEXT_PUBLIC_API_URL}/lookups/${campaignId}/live`;
      es = new EventSource(url, { withCredentials: true });
      
      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          setLogs((prev) => [...prev, { id: Date.now(), ...data }]);
        } catch (e) {
          // ignore parsing errors
        }
      };
    }
    
    return () => {
      if (es) es.close();
    };
  }, [campaignId, logs.length]);

  if (!progress && !error) {
    return (
      <Card>
        <div className="flex items-center gap-3 text-sm text-gray-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading progress…
        </div>
      </Card>
    );
  }

  if (error && !progress) {
    return (
      <Card>
        <div className="flex items-center gap-2 text-sm text-red-600">
          <AlertCircle className="w-4 h-4" /> {error}
        </div>
      </Card>
    );
  }

  const p = progress!;
  const isComplete = p.status === 'complete';
  const isFailed = p.status === 'failed';

  return (
    <Card>
      <CardHeader
        title="Enrichment progress"
        description={
          isComplete
            ? 'All companies have been processed.'
            : isFailed
              ? 'Processing failed. See details below.'
              : 'Running the waterfall enrichment pipeline.'
        }
        action={<StatusPill status={p.status} />}
      />

      <div className="space-y-4">
        <div>
          <div className="flex items-center justify-between text-sm mb-1.5">
            <span className="text-gray-600">
              {p.processed.toLocaleString()} of {p.total.toLocaleString()} processed
              {p.failed > 0 && (
                <span className="text-red-600 ml-2">· {p.failed} failed</span>
              )}
            </span>
            <span className="font-medium text-gray-900">{p.percentage}%</span>
          </div>
          <div className="h-2 w-full rounded-full bg-gray-100 overflow-hidden">
            <div
              className={cn(
                'h-full transition-all duration-500',
                isFailed ? 'bg-red-500' : isComplete ? 'bg-emerald-500' : 'bg-brand-500'
              )}
              style={{ width: `${Math.min(100, p.percentage)}%` }}
            />
          </div>
        </div>

        {p.errorMessage && (
          <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
            {p.errorMessage}
          </div>
        )}

        <div className="mt-4">
          <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">Live Activity Feed</h4>
          <div className="h-48 overflow-y-auto rounded-lg bg-gray-900 p-3 text-xs font-mono text-gray-300">
            {logs.length === 0 ? (
              <div className="text-gray-500 italic">Waiting for activity...</div>
            ) : (
              <div className="space-y-1.5">
                {logs.map((log) => (
                  <div key={log.id} className={cn(
                    "break-words",
                    log.type === 'success' ? 'text-emerald-400' : 'text-gray-300'
                  )}>
                    <span className="text-gray-500 mr-2">[{new Date(log.id).toLocaleTimeString()}]</span>
                    {log.message}
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function StatusPill({ status }: { status: CampaignProgress['status'] }) {
  if (status === 'complete') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
        <CheckCircle2 className="w-4 h-4" /> Complete
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-red-700">
        <AlertCircle className="w-4 h-4" /> Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-amber-700">
      <Loader2 className="w-4 h-4 animate-spin" />
      {status.charAt(0).toUpperCase() + status.slice(1)}
    </span>
  );
}
