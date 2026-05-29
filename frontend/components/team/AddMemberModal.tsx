'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import { Modal } from '@/components/common/Modal';
import { Button } from '@/components/common/Button';
import { Input } from '@/components/common/Input';
import { Select } from '@/components/common/Select';
import { apiClient, getApiError } from '@/lib/api-client';
import { DEFAULT_ROLES } from '@/lib/constants';
import { isEmail } from '@/lib/validation';
import type { TeamMember } from '@/types';

export function AddMemberModal({
  open,
  onClose,
  onAdded,
  roles = DEFAULT_ROLES,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (member: TeamMember) => void;
  roles?: string[];
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState(roles[0] || 'Engineering');
  const [email, setEmail] = useState('');
  const [saving, setSaving] = useState(false);

  function reset() {
    setName('');
    setEmail('');
    setRole(roles[0] || 'Engineering');
  }

  async function submit() {
    if (!name.trim()) {
      toast.error('Name is required');
      return;
    }
    if (email && !isEmail(email)) {
      toast.error('Enter a valid email address');
      return;
    }
    setSaving(true);
    try {
      const res = await apiClient.post<{ member: TeamMember }>('/team/members', {
        name: name.trim(),
        role,
        email: email.trim() || undefined,
      });
      toast.success('Team member added');
      onAdded(res.member);
      reset();
    } catch (err) {
      toast.error(getApiError(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="Add team member"
      description="Team members can help manage contact lookups and internal database records."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            Add member
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Jane Doe"
        />
        <Select
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          options={roles.map((r) => ({ value: r, label: r }))}
        />
        <Input
          label="Email (optional)"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="jane@company.com"
        />
      </div>
    </Modal>
  );
}
