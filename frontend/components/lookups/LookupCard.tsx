import Link from 'next/link';
import { Calendar, FileText, Users, User as UserIcon } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { formatRelative, STATUS_STYLES } from '@/lib/utils';
import type { Campaign } from '@/types';
import { useAuth } from '@/hooks/useAuth';

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  processing: 'Processing',
  complete: 'Complete',
  error: 'Error',
};

export function LookupCard({ campaign }: { campaign: Campaign }) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  return (
    <Link href={`/lookups/${campaign.id}`}>
      <Card className="hover:border-brand-200 transition-colors cursor-pointer flex flex-col h-full" padding="md">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-gray-900 truncate">{campaign.name}</h3>
            {campaign.description && (
              <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">{campaign.description}</p>
            )}
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
              STATUS_STYLES[campaign.status] || STATUS_STYLES.pending
            }`}
          >
            {STATUS_LABEL[campaign.status] || campaign.status}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-3 text-xs flex-grow">
          <Metric icon={<FileText className="w-3.5 h-3.5" />} label="Rows" value={campaign.csv_row_count} />
          <Metric
            icon={<Users className="w-3.5 h-3.5" />}
            label="Mode"
            value={campaign.processing_mode}
          />
          <Metric
            icon={<Calendar className="w-3.5 h-3.5" />}
            label="Created"
            value={formatRelative(campaign.created_at)}
          />
        </div>

        <div className="mt-3 flex items-center justify-between">
          {campaign.phone_numbers_enabled ? (
            <Badge color="violet">Phone enrichment</Badge>
          ) : (
            <div></div>
          )}
          {isAdmin && campaign.creator_name && (
            <div className="flex items-center gap-1 text-xs text-gray-500">
              <UserIcon className="w-3.5 h-3.5" />
              <span className="truncate max-w-[120px]">{campaign.creator_name}</span>
            </div>
          )}
        </div>
      </Card>
    </Link>
  );
}

function Metric({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-gray-400">
        {icon}
        {label}
      </span>
      <span className="text-gray-800 font-medium truncate">{value}</span>
    </div>
  );
}
