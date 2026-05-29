'use client';

import Link from 'next/link';
import { Building2, Mail, Phone, PlusCircle, Search } from 'lucide-react';
import { StatsCards } from '@/components/stats/StatsCards';
import { Card, CardHeader } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { FullPageSpinner } from '@/components/common/Spinner';
import { useFetch } from '@/hooks/useFetch';
import { formatRelative, STATUS_STYLES } from '@/lib/utils';
import type { Campaign } from '@/types';

interface StatsResponse {
  stats: {
    total_companies: number;
    total_contacts: number;
    contacts_with_email: number;
    contacts_with_phone: number;
  };
}

interface LookupsResponse {
  campaigns: Campaign[];
}

export default function DashboardPage() {
  const statsQ = useFetch<StatsResponse>('/companies/stats');
  const lookupsQ = useFetch<LookupsResponse>('/lookups');

  if (statsQ.loading && lookupsQ.loading) return <FullPageSpinner />;

  const stats = statsQ.data?.stats;
  const recent = (lookupsQ.data?.campaigns || []).slice(0, 5);

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Overview</h1>
          <p className="text-base text-gray-500 mt-2">
            Track your internal database growth and lookup activity.
          </p>
        </div>
        <Link href="/lookups/new">
          <Button size="lg" leftIcon={<PlusCircle className="w-5 h-5" />}>
            New lookup
          </Button>
        </Link>
      </div>

      <StatsCards
        stats={[
          {
            label: 'Companies in DB',
            value: stats?.total_companies ?? 0,
            icon: <Building2 className="w-6 h-6" />,
          },
          {
            label: 'Total contacts',
            value: stats?.total_contacts ?? 0,
            icon: <Search className="w-6 h-6" />,
          },
          {
            label: 'Contacts with email',
            value: stats?.contacts_with_email ?? 0,
            icon: <Mail className="w-6 h-6" />,
          },
          {
            label: 'Contacts with phone',
            value: stats?.contacts_with_phone ?? 0,
            icon: <Phone className="w-6 h-6" />,
          },
        ]}
      />

      <Card padding="md">
        <CardHeader
          title="Recent lookups"
          description="The five most recent lookups"
          action={
            <Link
              href="/lookups"
              className="text-sm font-medium text-brand-600 hover:text-brand-700"
            >
              View all
            </Link>
          }
        />
        {recent.length === 0 ? (
          <EmptyState
            icon={<Search className="w-5 h-5" />}
            title="No lookups yet"
            description="Upload a company list to match against your internal database and discover the rest."
            action={
              <Link href="/lookups/new">
                <Button leftIcon={<PlusCircle className="w-4 h-4" />}>Create lookup</Button>
              </Link>
            }
          />
        ) : (
          <ul className="divide-y divide-gray-100">
            {recent.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/lookups/${c.id}`}
                  className="flex items-center justify-between gap-4 py-3 hover:bg-gray-50 -mx-2 px-2 rounded"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{c.name}</p>
                    <p className="text-xs text-gray-500 mt-0.5">
                      {c.csv_row_count} companies · created {formatRelative(c.created_at)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                      STATUS_STYLES[c.status] || STATUS_STYLES.pending
                    }`}
                  >
                    {c.status}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
