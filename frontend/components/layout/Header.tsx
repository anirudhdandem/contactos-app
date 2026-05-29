'use client';

import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut, ChevronDown, User as UserIcon } from 'lucide-react';
import { useAuthStore } from '@/store/authStore';
import { apiClient } from '@/lib/api-client';

export function Header({ title }: { title?: string }) {
  const router = useRouter();
  const { user, logout } = useAuthStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  async function handleLogout() {
    try {
      await apiClient.post('/auth/logout');
    } catch {
      // noop — local logout is what matters
    }
    logout();
    router.replace('/login');
  }

  const initials =
    (user?.firstName?.[0] || user?.email?.[0] || '?').toUpperCase() +
    (user?.lastName?.[0] || '').toUpperCase();

  return (
    <header className="sticky top-0 z-10 flex items-center justify-between px-8 h-16 bg-white/80 backdrop-blur border-b border-gray-200">
      <div className="text-[15px] font-medium text-gray-700">{title}</div>

      <div className="relative" ref={ref}>
        <button
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2.5 text-[15px] text-gray-700 hover:text-gray-900"
        >
          <span className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 text-sm font-semibold flex items-center justify-center">
            {initials}
          </span>
          <span className="hidden sm:inline">{user?.email || 'Account'}</span>
          <ChevronDown className="w-4 h-4 text-gray-400" />
        </button>

        {open && (
          <div className="absolute right-0 mt-2 w-64 rounded-xl bg-white shadow-elevated border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <p className="text-sm font-medium text-gray-900 truncate">
                {user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : user?.email}
              </p>
              {user?.teamName && (
                <p className="text-xs text-gray-500 mt-0.5 truncate">{user.teamName}</p>
              )}
            </div>
            <button
              onClick={() => {
                setOpen(false);
                router.push('/settings');
              }}
              className="flex items-center w-full gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50"
            >
              <UserIcon className="w-4 h-4 text-gray-400" />
              Account settings
            </button>
            <button
              onClick={handleLogout}
              className="flex items-center w-full gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" />
              Sign out
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
