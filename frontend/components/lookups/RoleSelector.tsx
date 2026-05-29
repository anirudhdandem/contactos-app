'use client';

import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/common/Input';
import { Button } from '@/components/common/Button';
import { DEFAULT_ROLES } from '@/lib/constants';

export interface RoleSelection {
  role: string;
  requestedCount: number;
}

interface Props {
  selections: RoleSelection[];
  onChange: (next: RoleSelection[]) => void;
  totalRows?: number;
}

export function RoleSelector({ selections, onChange, totalRows }: Props) {
  const totalRequested = selections.reduce((sum, s) => sum + (s.requestedCount || 0), 0);
  const overBudget = totalRows != null && totalRequested > totalRows;

  function update(index: number, patch: Partial<RoleSelection>) {
    onChange(selections.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }
  function remove(index: number) {
    onChange(selections.filter((_, i) => i !== index));
  }
  function add() {
    onChange([...selections, { role: '', requestedCount: 1 }]);
  }

  return (
    <div className="space-y-3">
      {selections.length === 0 && (
        <p className="text-sm text-gray-500">
          Add the roles you want enriched (e.g. &ldquo;Product Managers&rdquo;,
          &ldquo;Engineering Leaders&rdquo;) and how many per company.
        </p>
      )}

      <datalist id="role-suggestions">
        {DEFAULT_ROLES.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>

      {selections.map((sel, i) => (
        <div key={i} className="flex items-end gap-3">
          <div className="flex-1">
            <Input
              label={i === 0 ? 'Role' : undefined}
              placeholder="e.g. Product Managers"
              value={sel.role}
              onChange={(e) => update(i, { role: e.target.value })}
              list="role-suggestions"
              autoFocus={i === selections.length - 1 && !sel.role}
            />
          </div>
          <div className="w-32">
            <Input
              label={i === 0 ? 'Count' : undefined}
              type="number"
              min={1}
              value={sel.requestedCount}
              onChange={(e) =>
                update(i, { requestedCount: parseInt(e.target.value, 10) || 0 })
              }
            />
          </div>
          <button
            type="button"
            onClick={() => remove(i)}
            className="mb-1 text-gray-400 hover:text-red-600 p-2"
            aria-label="Remove role"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}

      <Button variant="secondary" size="sm" onClick={add} leftIcon={<Plus className="w-4 h-4" />}>
        Add role
      </Button>

      {selections.length > 0 && (
        <div className="text-xs text-gray-500 pt-2 border-t border-gray-100">
          Total requested per company:{' '}
          <span className={overBudget ? 'text-red-600 font-medium' : 'text-gray-900 font-medium'}>
            {totalRequested}
          </span>
          {totalRows != null && (
            <span className="text-gray-400"> · {totalRows} companies in CSV</span>
          )}
        </div>
      )}
    </div>
  );
}
