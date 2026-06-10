'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Search,
  Building2,
  DatabaseZap,
  Users,
  PlugZap,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { APP_NAME } from '@/lib/constants';

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
}

// Every team member sees the same sidebar. Access scoping is enforced by
// the backend at the row level (e.g. a non-admin's /companies returns only
// companies that appear in lookups they created).
const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/lookups', label: 'Lookups', icon: Search },
  { href: '/companies', label: 'Companies', icon: Building2 },
  { href: '/database', label: 'Internal database', icon: DatabaseZap },
  { href: '/team', label: 'Team', icon: Users },
  { href: '/integrations', label: 'Integrations', icon: PlugZap },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();
  const items = NAV;

  return (
    <aside className="hidden md:flex w-72 shrink-0 flex-col border-r border-slate-800 bg-slate-900">
      <div className="px-7 py-6 border-b border-slate-800">
        <Link href="/dashboard" className="flex items-center gap-3 group">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white flex items-center justify-center font-semibold text-lg shadow-lg shadow-brand-900/40 ring-1 ring-white/10">
            C
          </div>
          <span className="font-semibold text-white text-lg tracking-tight">
            {APP_NAME}
          </span>
        </Link>
      </div>

      <nav className="flex-1 px-4 py-6 space-y-3">
        {items.map((item) => {
          const active =
            item.href === '/dashboard'
              ? pathname === '/dashboard'
              : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group relative flex items-center gap-4 px-4 py-3.5 rounded-xl text-base font-medium transition-colors',
                active
                  ? 'bg-slate-800 text-white shadow-inner ring-1 ring-white/5'
                  : 'text-slate-400 hover:bg-slate-800/60 hover:text-white'
              )}
            >
              {active && (
                <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-brand-400" />
              )}
              <Icon
                className={cn(
                  'w-6 h-6 transition-colors',
                  active ? 'text-brand-300' : 'text-slate-500 group-hover:text-slate-300'
                )}
              />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="px-7 py-4 border-t border-slate-800">
        <p className="text-xs text-slate-500">{APP_NAME} · v1.0</p>
      </div>
    </aside>
  );
}
