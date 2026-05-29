import clsx, { ClassValue } from 'clsx';
import { formatDistanceToNow, format } from 'date-fns';

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function formatRelative(date: string | Date): string {
  try {
    return formatDistanceToNow(new Date(date), { addSuffix: true });
  } catch {
    return '';
  }
}

export function formatDate(date: string | Date, formatStr = 'MMM d, yyyy'): string {
  try {
    return format(new Date(date), formatStr);
  } catch {
    return '';
  }
}

export const SOURCE_LABEL: Record<string, string> = {
  hunter: 'Hunter',
  snov: 'Snov.io',
  proxycurl: 'ProxyCurl',
  lusha: 'Lusha',
  datagma: 'Datagma',
  skrapp: 'Skrapp',
  apollo: 'Apollo',
  none: 'No source',
};

export const SOURCE_COLOR: Record<string, string> = {
  hunter: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  snov: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  proxycurl: 'bg-teal-50 text-teal-700 ring-teal-600/20',
  lusha: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  datagma: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  skrapp: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-600/20',
  apollo: 'bg-violet-50 text-violet-700 ring-violet-600/20',
  none: 'bg-gray-50 text-gray-600 ring-gray-500/20',
};

export const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-gray-50 text-gray-700 ring-gray-600/20',
  queued: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  processing: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  complete: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  error: 'bg-red-50 text-red-700 ring-red-600/20',
  failed: 'bg-red-50 text-red-700 ring-red-600/20',
};
