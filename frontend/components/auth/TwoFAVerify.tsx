'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Card } from '@/components/common/Card';
import { apiClient, getApiError } from '@/lib/api-client';
import { useAuthStore } from '@/store/authStore';

export function TwoFAVerify() {
  const router = useRouter();
  const { tempToken, twoFAMethod, setAuth, clearTwoFAChallenge } = useAuthStore();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!tempToken) {
      router.replace('/login');
      return;
    }
    if (code.trim().length < 6) {
      setError('Enter the 6-digit code');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.post<{
        user: any;
        accessToken: string;
        refreshToken: string;
      }>('/auth/2fa/verify-login', { tempToken, code: code.trim() });
      setAuth(res.user, res.accessToken, res.refreshToken);
      toast.success('Signed in');
      router.push('/dashboard');
    } catch (err) {
      setError(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card padding="lg" className="w-full max-w-md">
      <div className="text-center mb-8">
        <div className="inline-flex w-11 h-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 mb-4">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <h1 className="text-xl font-semibold text-gray-900">Two-factor authentication</h1>
        <p className="text-sm text-gray-500 mt-1">
          {twoFAMethod === 'authenticator'
            ? 'Enter the 6-digit code from your authenticator app'
            : 'Enter the 6-digit code we sent to your email'}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Verification code"
          inputMode="numeric"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="123456"
          autoComplete="one-time-code"
          required
        />

        {error && (
          <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <Button type="submit" loading={loading} className="w-full">
          Verify and sign in
        </Button>
      </form>

      <button
        type="button"
        onClick={() => {
          clearTwoFAChallenge();
          router.replace('/login');
        }}
        className="block text-center w-full mt-6 text-sm text-gray-500 hover:text-gray-700"
      >
        Cancel and sign in again
      </button>
    </Card>
  );
}
