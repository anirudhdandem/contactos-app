import { Mail, Trash2 } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import type { TeamMember } from '@/types';

export function TeamMemberCard({
  member,
  onDelete,
}: {
  member: TeamMember;
  onDelete?: (member: TeamMember) => void;
}) {
  const initials = member.name
    .split(/\s+/)
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

  return (
    <Card padding="md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-brand-100 text-brand-700 text-sm font-semibold flex items-center justify-center shrink-0">
            {initials || '?'}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900 truncate">{member.name}</p>
            <div className="mt-1">
              <Badge color="blue">{member.role}</Badge>
            </div>
            {member.email && (
              <a
                href={`mailto:${member.email}`}
                className="inline-flex items-center gap-1 text-xs text-gray-500 hover:text-brand-600 mt-2"
              >
                <Mail className="w-3 h-3" />
                {member.email}
              </a>
            )}
          </div>
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(member)}
            className="text-gray-400 hover:text-red-600"
            aria-label="Remove member"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </Card>
  );
}
