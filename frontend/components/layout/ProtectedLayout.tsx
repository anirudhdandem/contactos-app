'use client';

import { ReactNode } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { FullPageSpinner } from '@/components/common/Spinner';

export function ProtectedLayout({
  children,
  title,
}: {
  children: ReactNode;
  title?: string;
}) {
  const { user, accessToken, loading } = useAuth({ redirectIfUnauthenticated: true });

  if (!accessToken) return null;
  if (loading && !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-50">
        <FullPageSpinner />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-surface-50">
      <Sidebar />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title={title} />
        <main className="flex-1 overflow-x-hidden">
          <div className="px-10 py-10">{children}</div>
        </main>
      </div>
    </div>
  );
}
