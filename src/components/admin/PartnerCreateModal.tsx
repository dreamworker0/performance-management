import React from 'react';
import type { CreatePartnerInput } from '../../types/partner';
import type { PartnerType } from '../../types/master';
import { formatPhoneNumber } from '../../hooks/useOrgApplication';

interface PartnerCreateModalProps {
  form: CreatePartnerInput;
  setForm: React.Dispatch<React.SetStateAction<CreatePartnerInput>>;
  types: PartnerType[];
  onSubmit: (e: React.FormEvent) => Promise<void>;
  onClose: () => void;
}

export function PartnerCreateModal({ form, setForm, types, onSubmit, onClose }: PartnerCreateModalProps) {
  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-md p-6 space-y-3"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">
          신규 단체 등록
        </h2>
        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
              단체명 *
            </label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              maxLength={100}
              autoFocus
              className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
              단체유형 *
            </label>
            <select
              value={form.partnerTypeId}
              onChange={(e) => setForm({ ...form, partnerTypeId: e.target.value })}
              className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            >
              <option value="">선택...</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                담당자
              </label>
              <input
                type="text"
                value={form.contactName ?? ''}
                onChange={(e) => setForm({ ...form, contactName: e.target.value })}
                maxLength={50}
                className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                연락처
              </label>
              <input
                type="text"
                value={form.phone ?? ''}
                onChange={(e) => setForm({ ...form, phone: formatPhoneNumber(e.target.value) })}
                maxLength={20}
                placeholder="010-0000-0000"
                className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm select-none py-1">
            <input
              type="checkbox"
              checked={form.isActive ?? true}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            <span className="text-surface-700 dark:text-surface-300">활성</span>
          </label>
          <div className="flex gap-2 justify-end pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-sm font-medium rounded text-surface-900 dark:text-surface-100"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
            >
              등록
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
