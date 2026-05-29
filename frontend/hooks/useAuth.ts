'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { apiClient } from '@/lib/api-client';

export function useAuth(options: { redirectIfUnauthenticated?: boolean } = {}) {
  const router = useRouter();
  const { user, accessToken, setUser, logout } = useAuthStore();
  const [loading, setLoading] = useState(!user && !!accessToken);

  useEffect(() => {
    if (!accessToken) {
      if (options.redirectIfUnauthenticated) router.replace('/login');
      return;
    }
    if (user) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    apiClient
      .get<{ user: any }>('/auth/current')
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch(() => {
        if (!cancelled) {
          logout();
          if (options.redirectIfUnauthenticated) router.replace('/login');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [accessToken, user, setUser, logout, router, options.redirectIfUnauthenticated]);

  return { user, accessToken, loading };
}
