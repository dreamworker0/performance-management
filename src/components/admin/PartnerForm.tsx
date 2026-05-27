/**
 * PartnerForm — 단체 협력(PARTNER) 실적 입력 폼.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getPartners } from '../../lib/api/partners';
import { createPerformanceRecord } from '../../lib/api/performance';
import type { Partner } from '../../types/partner';
import { EditField } from './RecordEntryFormHelpers';

export function PartnerForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerId, setPartnerId] = useState('');
  const [headCount, setHeadCount] = useState(1);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  useEffect(() => {
    getPartners({ isActive: true })
      .then(setPartners)
      .catch(() => toast.error('단체 목록을 불러오지 못했습니다.'));
  }, []);

  async function submit() {
    if (!partnerId) {
      toast.error('단체를 선택해주세요.');
      return;
    }
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId,
        date,
        session,
        partnerId,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      setPartnerId('');
      setHeadCount(1);
      setNote('');
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      <EditField label="단체" colSpan>
        <select
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="">선택...</option>
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.partnerType.name})
            </option>
          ))}
        </select>
      </EditField>
      <EditField label="참여 인원수">
        <input
          type="number"
          min={1}
          value={headCount}
          onChange={(e) => setHeadCount(Math.max(1, Number(e.target.value)))}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <EditField label="유료/무료">
        <select
          value={isPaid}
          onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="null">무관</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
      <EditField label="활동 내용" colSpan>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <div className="col-span-2 flex items-center gap-2 pt-1 pb-1">
        <label className="flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={keepOpen}
            onChange={(e) => setKeepOpen(e.target.checked)}
            className="rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 w-3.5 h-3.5"
          />
          <span className="text-xs text-surface-600 dark:text-surface-400">계속해서 실적 입력</span>
        </label>
      </div>
      <div className="col-span-2">
        <button
          onClick={submit}
          disabled={saving}
          className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
        >
          {saving ? '등록 중...' : '등록'}
        </button>
      </div>
    </div>
  );
}
