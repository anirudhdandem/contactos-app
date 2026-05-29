'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { ExternalLink, Info, KeyRound } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { apiClient, getApiError } from '@/lib/api-client';
import { SERVICE_LABELS, SERVICE_LOGIN_URLS } from '@/lib/constants';

interface ServiceKeyHelp {
  label: string;
  placeholder: string;
  hint: string;
}

const KEY_HELP: Record<string, ServiceKeyHelp> = {
  snov: {
    label: 'User ID + Secret',
    placeholder: 'user_id:secret',
    hint: 'Snov.io uses OAuth, not a single API key. Paste your User ID and Secret separated by a colon (e.g. abc123:xyz789). We\'ll exchange them for an access token automatically.',
  },
};

const DEFAULT_HELP: ServiceKeyHelp = {
  label: 'API key',
  placeholder: '••••••••••••••••',
  hint: '',
};

export function ApiConnectModal({
  open,
  service,
  isUpdate,
  onClose,
  onSaved,
}: {
  open: boolean;
  service: string | null;
  isUpdate: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) setApiKey('');
  }, [open]);

  async function submit() {
    if (!service) return;
    if (!apiKey.trim()) {
      toast.error('Enter an API key');
      return;
    }
    setSaving(true);
    try {
      await apiClient.post(`/integrations/${service}`, { apiKey: apiKey.trim() });
      toast.success(isUpdate ? 'API key updated' : 'Integration connected');
      onSaved();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSaving(false);
    }
  }

  const label = service ? SERVICE_LABELS[service] || service : '';
  const loginUrl = service ? SERVICE_LOGIN_URLS[service] : null;
  const help = (service && KEY_HELP[service]) || DEFAULT_HELP;

  return (
    <Modal
      open={open && !!service}
      onClose={() => !saving && onClose()}
      title={isUpdate ? `Rotate ${label} key` : `Connect ${label}`}
      description="Your key is encrypted at rest and validated against the provider before saving."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {isUpdate ? 'Update key' : 'Connect'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {loginUrl && (
          <div className="flex items-start gap-3 rounded-lg border border-brand-100 bg-brand-50/60 p-3.5">
            <div className="w-8 h-8 rounded-lg bg-white text-brand-600 border border-brand-100 flex items-center justify-center shrink-0">
              <ExternalLink className="w-4 h-4" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-900">Don&apos;t have a key yet?</p>
              <p className="text-xs text-gray-600 mt-0.5">
                Open the {label} dashboard, sign in, and copy your API credentials from the API settings page.
              </p>
              <a
                href={loginUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700 mt-2"
              >
                Open {label} dashboard
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}

        {help.hint && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-100 bg-amber-50/60 px-3 py-2.5 text-xs text-amber-900">
            <Info className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{help.hint}</span>
          </div>
        )}

        <Input
          label={help.label}
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={help.placeholder}
          leftIcon={<KeyRound className="w-4 h-4" />}
          autoComplete="off"
        />
      </div>
    </Modal>
  );
}
