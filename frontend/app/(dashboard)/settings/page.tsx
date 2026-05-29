'use client';

import { Card, CardHeader } from '@/components/common/Card';
import { TwoFASetup } from '@/components/auth/TwoFASetup';
import { useAuthStore } from '@/store/authStore';

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Settings</h1>
        <p className="text-base text-gray-500 mt-2">
          Manage account preferences and security.
        </p>
      </div>

      <Card>
        <CardHeader title="Account" />
        <dl className="text-sm divide-y divide-gray-100">
          <Row label="Name" value={fullName(user) || '—'} />
          <Row label="Email" value={user?.email || '—'} />
          <Row label="Team" value={user?.teamName || '—'} />
        </dl>
      </Card>

      <TwoFASetup />
    </div>
  );
}

function fullName(user: { firstName?: string; lastName?: string } | null | undefined) {
  if (!user) return '';
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between py-2.5">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 font-medium">{value}</dd>
    </div>
  );
}
