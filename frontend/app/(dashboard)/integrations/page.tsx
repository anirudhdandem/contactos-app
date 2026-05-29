'use client';

import { useState } from 'react';
import { FullPageSpinner } from '@/components/common/Spinner';
import { ApiConnectModal } from '@/components/integrations/ApiConnectModal';
import { CredentialsList } from '@/components/integrations/CredentialsList';
import { useFetch } from '@/hooks/useFetch';
import type { Integration } from '@/types';

export default function IntegrationsPage() {
  const { data, loading, error, refresh } = useFetch<{ integrations: Integration[] }>(
    '/integrations'
  );

  const [modalService, setModalService] = useState<string | null>(null);
  const [modalIsUpdate, setModalIsUpdate] = useState(false);

  function openConnect(service: string, isUpdate: boolean) {
    setModalService(service);
    setModalIsUpdate(isUpdate);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">Integrations</h1>
        <p className="text-base text-gray-500 mt-2">
          Connect data provider API keys. The waterfall queries each active provider in order.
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
          integrations={data?.integrations || []}
          onConnect={openConnect}
          onChanged={refresh}
        />
      )}

      <ApiConnectModal
        open={!!modalService}
        service={modalService}
        isUpdate={modalIsUpdate}
        onClose={() => setModalService(null)}
        onSaved={() => {
          setModalService(null);
          refresh();
        }}
      />
    </div>
  );
}
