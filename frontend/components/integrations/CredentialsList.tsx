import { ApiCard } from './ApiCard';
import type { Integration } from '@/types';

export function CredentialsList({
  integrations,
  onConnect,
  onChanged,
}: {
  integrations: Integration[];
  onConnect: (service: string, isUpdate: boolean) => void;
  onChanged: () => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {integrations.map((i) => (
        <ApiCard
          key={i.serviceName}
          integration={i}
          onConnect={() => onConnect(i.serviceName, i.isConnected)}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}
