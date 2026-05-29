'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient, getApiError } from '@/lib/api-client';

export function useFetch<T>(url: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(!!url);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);
  const hasData = useRef(false);

  const refresh = useCallback(async () => {
    if (!url) return;
    const myId = ++reqId.current;
    if (!hasData.current) setLoading(true);
    setError(null);
    try {
      const res = await apiClient.get<T>(url);
      if (reqId.current === myId) {
        setData(res);
        hasData.current = true;
      }
    } catch (err) {
      if (reqId.current === myId) setError(getApiError(err));
    } finally {
      if (reqId.current === myId) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { data, loading, error, refresh, setData };
}
