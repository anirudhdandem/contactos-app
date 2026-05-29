import { cn, SOURCE_COLOR, SOURCE_LABEL } from '@/lib/utils';

const EXTENDED_LABEL: Record<string, string> = {
  ...SOURCE_LABEL,
  internal_upload: 'Internal upload',
  manual: 'Manual',
};

const EXTENDED_COLOR: Record<string, string> = {
  ...SOURCE_COLOR,
  internal_upload: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  manual: 'bg-gray-50 text-gray-700 ring-gray-600/20',
};

export function SourceBadge({ source, className }: { source?: string; className?: string }) {
  const key = source && EXTENDED_LABEL[source] ? source : 'none';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        EXTENDED_COLOR[key],
        className
      )}
    >
      {EXTENDED_LABEL[key]}
    </span>
  );
}
