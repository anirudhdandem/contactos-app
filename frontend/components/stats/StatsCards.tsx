import { ReactNode } from 'react';
import { Card } from '@/components/common/Card';
import { cn } from '@/lib/utils';

interface Stat {
  label: string;
  value: ReactNode;
  icon?: ReactNode;
  hint?: string;
}

export function StatsCards({ stats }: { stats: Stat[] }) {
  return (
    <div className={cn('grid gap-5', gridFor(stats.length))}>
      {stats.map((s) => (
        <Card key={s.label} padding="lg">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-gray-500 font-semibold">
                {s.label}
              </p>
              <p className="mt-3 text-3xl font-semibold text-gray-900 tabular-nums">
                {s.value}
              </p>
              {s.hint && <p className="text-sm text-gray-500 mt-1.5">{s.hint}</p>}
            </div>
            {s.icon && (
              <div className="w-12 h-12 shrink-0 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                {s.icon}
              </div>
            )}
          </div>
        </Card>
      ))}
    </div>
  );
}

function gridFor(n: number): string {
  if (n <= 2) return 'grid-cols-1 sm:grid-cols-2';
  if (n === 3) return 'grid-cols-1 sm:grid-cols-3';
  return 'grid-cols-2 lg:grid-cols-4';
}
