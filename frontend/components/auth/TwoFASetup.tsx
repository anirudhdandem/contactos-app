'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Copy, ShieldCheck, ShieldOff } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Card, CardHeader } from '@/components/common/Card';
import { Select } from '@/components/common/Select';
import { apiClient, getApiError } from '@/lib/api-client';
import { useAuthStore } from '@/store/authStore';

interface SetupResponse {
  setupToken: string;
  qrCode: string;
  backupCodes: string[];
  method: 'authenticator' | 'email';
}

export function TwoFASetup() {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);

  const [method, setMethod] = useState<'authenticator' | 'email'>('authenticator');
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const enabled = !!user?.twoFAEnabled;

  async function startSetup() {
    setLoading(true);
    try {
      const res = await apiClient.post<SetupResponse>('/auth/2fa/setup', { method });
      setSetup(res);
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  async function verifySetup() {
    if (!setup) return;
    if (code.trim().length < 6) {
      toast.error('Enter the 6-digit code');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/auth/2fa/verify-setup', {
        setupToken: setup.setupToken,
        code: code.trim(),
      });
      if (user) setUser({ ...user, twoFAEnabled: true, twoFAMethod: setup.method });
      toast.success('Two-factor authentication enabled');
      setSetup(null);
      setCode('');
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  async function disable() {
    if (!password) {
      toast.error('Enter your password to disable 2FA');
      return;
    }
    setLoading(true);
    try {
      await apiClient.post('/auth/2fa/disable', { password });
      if (user) setUser({ ...user, twoFAEnabled: false, twoFAMethod: undefined });
      toast.success('Two-factor authentication disabled');
      setPassword('');
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setLoading(false);
    }
  }

  function copy(value: string) {
    navigator.clipboard.writeText(value);
    toast.success('Copied');
  }

  return (
    <Card>
      <CardHeader
        title="Two-factor authentication"
        description={
          enabled
            ? 'Your account is protected with 2FA.'
            : 'Add an extra layer of protection to your account.'
        }
        action={
          enabled ? (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
              <ShieldCheck className="w-4 h-4" /> Enabled
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500">
              <ShieldOff className="w-4 h-4" /> Disabled
            </span>
          )
        }
      />

      {enabled ? (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">
            Method: <span className="font-medium text-gray-900">{user?.twoFAMethod}</span>
          </p>
          <Input
            label="Confirm your password to disable 2FA"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Button variant="danger" onClick={disable} loading={loading}>
            Disable 2FA
          </Button>
        </div>
      ) : setup ? (
        <div className="space-y-5">
          {setup.method === 'authenticator' && setup.qrCode && (
            <div>
              <p className="text-sm text-gray-600 mb-3">
                Scan this QR code with your authenticator app (Google Authenticator, 1Password, Authy):
              </p>
              <div className="inline-block rounded-lg border border-gray-200 p-3 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={setup.qrCode} alt="2FA QR code" className="w-44 h-44" />
              </div>
            </div>
          )}

          <div>
            <p className="text-sm font-medium text-gray-700 mb-2">Backup codes</p>
            <p className="text-xs text-gray-500 mb-3">
              Save these codes somewhere safe. Each can be used once to sign in if you lose access.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {setup.backupCodes.map((bc) => (
                <button
                  type="button"
                  key={bc}
                  onClick={() => copy(bc)}
                  className="flex items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-mono text-gray-700 hover:bg-gray-100"
                >
                  {bc}
                  <Copy className="w-3 h-3 text-gray-400" />
                </button>
              ))}
            </div>
          </div>

          <Input
            label="Enter the 6-digit code to confirm"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
          />

          <div className="flex gap-3">
            <Button onClick={verifySetup} loading={loading}>
              Confirm and enable
            </Button>
            <Button variant="secondary" onClick={() => setSetup(null)} disabled={loading}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Select
            label="Method"
            value={method}
            onChange={(e) => setMethod(e.target.value as 'authenticator' | 'email')}
            options={[
              { value: 'authenticator', label: 'Authenticator app (recommended)' },
              { value: 'email', label: 'Email' },
            ]}
          />
          <Button onClick={startSetup} loading={loading}>
            Set up 2FA
          </Button>
        </div>
      )}
    </Card>
  );
}
