'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { PlusCircle, Search } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Select } from '@/components/common/Select';
import { EmptyState } from '@/components/common/EmptyState';
import { FullPageSpinner } from '@/components/common/Spinner';
import { LookupCard } from '@/components/lookups/LookupCard';
import { useFetch } from '@/hooks/useFetch';
import { useAuthStore } from '@/store/authStore';
import type { Campaign } from '@/types';

interface CreatorOption {
  id: string;
  email: string;
  name: string;
}

export default function LookupsPage() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = user?.role === 'admin';

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [creator, setCreator] = useState('');

  // The lookups query string gains ?creator=<userId> when an admin picks a
  // creator from the dropdown. The backend ignores it for non-admins, so we
  // can safely always include it.
  const lookupsUrl = creator ? `/lookups?creator=${creator}` : '/lookups';
  const { data, loading, error } = useFetch<{ campaigns: Campaign[] }>(
    lookupsUrl,
    [creator]
  );

  // Admin-only: feed the dropdown with everyone on the team who has actually
  // created a lookup. Non-admin sessions never call this endpoint.
  const creatorsQ = useFetch<{ creators: CreatorOption[] }>(
    isAdmin ? '/lookups/creators' : null
  );

  const filtered = useMemo(() => {
    const list = data?.campaigns || [];
    return list.filter((c) => {
      if (status && c.status !== status) return false;
      if (search && !c.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [data, search, status]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Lookups</h1>
          <p className="text-base text-gray-500 mt-2">
            Upload a company list, match against your internal database, and find missing contacts.
          </p>
        </div>
        <Link href="/lookups/new">
          <Button leftIcon={<PlusCircle className="w-4 h-4" />}>New lookup</Button>
        </Link>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[240px]">
          <Input
            placeholder="Search lookups..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            leftIcon={<Search className="w-4 h-4" />}
          />
        </div>
        <div className="w-44">
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              { value: '', label: 'All statuses' },
              { value: 'pending', label: 'Pending' },
              { value: 'processing', label: 'Processing' },
              { value: 'complete', label: 'Complete' },
              { value: 'error', label: 'Error' },
            ]}
          />
        </div>
        {isAdmin && (
          <div className="w-56">
            <Select
              value={creator}
              onChange={(e) => setCreator(e.target.value)}
              options={[
                { value: '', label: 'All creators' },
                ...((creatorsQ.data?.creators || []).map((c) => ({
                  value: c.id,
                  label: c.name,
                }))),
              ]}
            />
          </div>
        )}
      </div>

      {loading ? (
        <FullPageSpinner />
      ) : error ? (
        <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Search className="w-5 h-5" />}
          title={search || status ? 'No matching lookups' : 'No lookups yet'}
          description={
            search || status
              ? 'Try clearing your filters to see all lookups.'
              : 'Upload a CSV to start your first lookup.'
          }
          action={
            !search && !status ? (
              <Link href="/lookups/new">
                <Button leftIcon={<PlusCircle className="w-4 h-4" />}>Create lookup</Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((c) => (
            <LookupCard key={c.id} campaign={c} />
          ))}
        </div>
      )}
    </div>
  );
}
