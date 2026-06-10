import { ApiCard } from './ApiCard';
import type { ServiceIntegration } from '@/types';

export function CredentialsList({
  services,
  onAddKey,
  onChanged,
}: {
  services: ServiceIntegration[];
  onAddKey: (service: string) => void;
  onChanged: () => void;
}) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {services.map((s) => (
        <ApiCard
          key={s.serviceName}
          service={s}
          onAddKey={() => onAddKey(s.serviceName)}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}
