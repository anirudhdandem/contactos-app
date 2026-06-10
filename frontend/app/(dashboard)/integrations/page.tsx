'use client';

import { useState } from 'react';
import { FullPageSpinner } from '@/components/common/Spinner';
import { ApiConnectModal } from '@/components/integrations/ApiConnectModal';
import { CredentialsList } from '@/components/integrations/CredentialsList';
import { useFetch } from '@/hooks/useFetch';
import type { ServiceIntegration } from '@/types';

export default function IntegrationsPage() {
  const { data, loading, error, refresh } = useFetch<{ services: ServiceIntegration[] }>(
    '/integrations'
  );

  const [modalService, setModalService] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Integrations</h1>
        <p className="text-base text-gray-500 mt-2">
          Connect data provider API keys. The waterfall tries Hunter, then Snov, then Apollo
          (paid), then Tavily (free web search, only used if the first three return nothing).
          Add multiple keys per provider — when one runs out of credits, the next one is used
          automatically.
        </p>
      </div>

      {loading ? (
        <FullPageSpinner />
      ) : error ? (
        <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : (
        <CredentialsList
          services={data?.services || []}
          onAddKey={(service) => setModalService(service)}
          onChanged={refresh}
        />
      )}

      <ApiConnectModal
        open={!!modalService}
        service={modalService}
        onClose={() => setModalService(null)}
        onSaved={() => {
          setModalService(null);
          refresh();
        }}
      />
    </div>
  );
}
