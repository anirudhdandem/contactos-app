import { TeamMemberCard } from './TeamMemberCard';
import { EmptyState } from '@/components/common/EmptyState';
import { Users } from 'lucide-react';
import type { TeamMember } from '@/types';

export function MembersList({
  members,
  onDelete,
  emptyAction,
}: {
  members: TeamMember[];
  onDelete?: (member: TeamMember) => void;
  emptyAction?: React.ReactNode;
}) {
  if (members.length === 0) {
    return (
      <EmptyState
        icon={<Users className="w-5 h-5" />}
        title="No team members yet"
        description="Add team members to route leads by role."
        action={emptyAction}
      />
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {members.map((m) => (
        <TeamMemberCard key={m.id} member={m} onDelete={onDelete} />
      ))}
    </div>
  );
}
