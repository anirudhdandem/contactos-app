'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { FullPageSpinner } from '@/components/common/Spinner';
import { Modal } from '@/components/common/Modal';
import { AddMemberModal } from '@/components/team/AddMemberModal';
import { MembersList } from '@/components/team/MembersList';
import { ApolloQuotaPanel } from '@/components/team/ApolloQuotaPanel';
import { useFetch } from '@/hooks/useFetch';
import { apiClient, getApiError } from '@/lib/api-client';
import { useAuthStore } from '@/store/authStore';
import type { TeamMember } from '@/types';

export default function TeamPage() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin');
  const { data, loading, error, refresh } = useFetch<{ members: TeamMember[] }>(
    '/team/members'
  );
  const rolesQ = useFetch<{ roles: string[] }>('/team/roles');

  const [adding, setAdding] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<TeamMember | null>(null);
  const [removing, setRemoving] = useState(false);

  async function handleDelete() {
    if (!confirmRemove) return;
    setRemoving(true);
    try {
      await apiClient.delete(`/team/members/${confirmRemove.id}`);
      toast.success(`${confirmRemove.name} removed`);
      setConfirmRemove(null);
      refresh();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">Team</h1>
          <p className="text-base text-gray-500 mt-2">
            Manage who can work on contact lookups and internal database records.
          </p>
        </div>
        <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
          Add member
        </Button>
      </div>

      {loading ? (
        <FullPageSpinner />
      ) : error ? (
        <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : (
        <MembersList
          members={data?.members || []}
          onDelete={(m) => setConfirmRemove(m)}
          emptyAction={
            <Button leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAdding(true)}>
              Add member
            </Button>
          }
        />
      )}

      <AddMemberModal
        open={adding}
        onClose={() => setAdding(false)}
        roles={rolesQ.data?.roles}
        onAdded={() => {
          setAdding(false);
          refresh();
        }}
      />

      <Modal
        open={!!confirmRemove}
        onClose={() => !removing && setConfirmRemove(null)}
        title="Remove team member"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setConfirmRemove(null)}
              disabled={removing}
            >
              Cancel
            </Button>
            <Button variant="danger" loading={removing} onClick={handleDelete}>
              Remove
            </Button>
          </>
        }
      >
        <p className="text-sm text-gray-600">
          Remove <span className="font-semibold">{confirmRemove?.name}</span> from your team?
          Leads already assigned to them will be unassigned.
        </p>
      </Modal>

      {isAdmin && <ApolloQuotaPanel />}
    </div>
  );
}
