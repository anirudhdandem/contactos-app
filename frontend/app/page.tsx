'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';

export default function Home() {
  const router = useRouter();
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    router.replace(accessToken ? '/dashboard' : '/login');
  }, [accessToken, router]);

  return (
    <div className="flex h-screen items-center justify-center bg-surface-50">
      <div className="text-gray-500 text-sm">Loading ContactOS…</div>
    </div>
  );
}
