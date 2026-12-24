/**
 * PartnerForm — 단체 협력(PARTNER) 실적 입력 폼.
 *
 * 예전에는 단체를 드롭다운에서 하나 고르고 등록을 누르는 것을 반복했다. 캠페인처럼
 * 하루에 100곳이 넘는 날에는 그 반복이 그대로 시간이 됐다. 출석부·직원 입력과 같은
 * 방식으로 **여러 단체를 체크해 한 번에 등록**한다.
 *
 * 인원수는 단체마다 다르므로 체크한 줄에서 바로 고친다(기본 1명).
 * 유료/무료·활동은 이 등록 묶음에 공통으로 붙는다.
 */
import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getPartners } from '../../lib/api/partners';
import { createBulkPartner } from '../../lib/api/performance';
import { partnerTypeNames, type Partner } from '../../types/partner';
import { paidSelectValue } from '../../lib/paidDefault';
import { EditField } from './RecordEntryFormHelpers';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { matchesSearch } from '../../lib/searchMatch';

export function PartnerForm({
  categoryId,
  categoryIsPaid,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  /** 사업에 정해 둔 유료/무료 — 이 폼의 기본값이 된다. */
  categoryIsPaid?: boolean | null;
  date: string;
  session: number;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [search, setSearch] = useState('');
  /** 체크한 단체 → 참여 인원수. Map이라 체크 순서도 남는다. */
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  // 사업 관리에서 정한 유료/무료로 시작한다. 정해 두지 않은 사업이면 지금처럼 비워 둔다.
  const [isPaid, setIsPaid] = useState(() => paidSelectValue(categoryIsPaid));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [keepOpen, setKeepOpen] = useState(false);

  // 체크한 단체·적어 둔 활동이 있으면 메뉴 이동 전에 묻는다.
  useUnsavedGuard(picked.size > 0 || note.trim() !== '', '단체 실적 입력');

  useEffect(() => {
    getPartners({ isActive: true })
      .then(setPartners)
      .catch(() => toast.error('단체 목록을 불러오지 못했습니다.'));
    setPicked(new Map());
  }, [categoryId]);

  const visible = useMemo(() => {
    if (!search.trim()) return partners;
    return partners.filter((p) => matchesSearch(search, p.name, partnerTypeNames(p)));
  }, [partners, search]);

  const totalHead = useMemo(
    () => Array.from(picked.values()).reduce((sum, n) => sum + n, 0),
    [picked],
  );

  function toggle(id: string) {
    setPicked((prev) => {
      const next = new Map(prev);
      if (next.has(id)) next.delete(id);
      else next.set(id, 1);
      return next;
    });
  }

  // 지금 보이는(검색으로 좁힌) 단체를 모두 체크한다. 이미 적어 둔 인원수는 건드리지 않는다.
  function selectAllVisible() {
    setPicked((prev) => {
      const next = new Map(prev);
      for (const p of visible) if (!next.has(p.id)) next.set(p.id, 1);
      return next;
    });
  }

  function setHeadCount(id: string, value: number) {
    setPicked((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.set(id, Math.max(1, value));
      return next;
    });
  }

  async function submit() {
    if (picked.size === 0) {
      toast.error('체크된 단체가 없습니다.');
      return;
    }
    setSaving(true);
    try {
      // 이름이 아니라 id로 보낸다 — 같은 이름의 단체가 여럿 있을 수 있다(동네가 다른 같은 이름의 가게 등).
      const result = await createBulkPartner(
        Array.from(picked.entries()).map(([partnerId, headCount]) => ({
          categoryId,
          date,
          session,
          partnerId,
          headCount,
          isPaid: isPaid === 'null' ? null : isPaid === 'true',
          note: note || null,
        })),
      );
      const skipped = (result.requested ?? picked.size) - result.added;
      toast.success(
        skipped > 0
          ? `${result.added}곳 등록 (중복 ${skipped}곳 제외)`
          : `${result.added}곳 · ${totalHead}명 등록`,
      );
      setPicked(new Map());
      setNote('');
      onSaved(!keepOpen);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        체크한 단체를 한 번에 등록합니다. 인원수는 단체마다 따로 적을 수 있습니다.
      </p>

      <div className="flex items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="단체명·유형으로 찾기"
          aria-label="단체 찾기"
          className="flex-1 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        <button
          type="button"
          onClick={selectAllVisible}
          disabled={visible.length === 0}
          className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600 disabled:opacity-50"
        >
          전체 선택
        </button>
        <button
          type="button"
          onClick={() => setPicked(new Map())}
          className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
        >
          전체 해제
        </button>
      </div>

      <p className="text-xs text-surface-600 dark:text-surface-400">
        단체 {visible.length}곳 · 체크 {picked.size}곳
        {picked.size > 0 && ` · 합계 ${totalHead}명`}
      </p>

      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {visible.length === 0 && (
          <p className="px-3 py-4 text-xs text-surface-500 text-center">
            {partners.length === 0 ? '등록된 단체가 없습니다.' : '찾는 단체가 없습니다.'}
          </p>
        )}
        {visible.map((p) => {
          const checked = picked.has(p.id);
          return (
            <div
              key={p.id}
              className="flex items-center gap-2 px-3 py-2 border-b border-surface-100 dark:border-surface-700 last:border-0 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                <input type="checkbox" checked={checked} onChange={() => toggle(p.id)} />
                <span className="text-sm text-surface-900 dark:text-surface-100 truncate">
                  {p.name}
                </span>
                <span className="text-xs text-surface-500 shrink-0">{partnerTypeNames(p)}</span>
              </label>
              <div className="flex items-center gap-1 shrink-0">
                <input
                  type="number"
                  min={1}
                  value={checked ? picked.get(p.id) : ''}
                  disabled={!checked}
                  onChange={(e) => setHeadCount(p.id, Number(e.target.value))}
                  aria-label={`${p.name} 참여 인원수`}
                  className="w-16 px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-right text-surface-900 dark:text-surface-100 disabled:bg-surface-50 dark:disabled:bg-surface-900 disabled:text-surface-400"
                />
                <span className="text-xs text-surface-500">명</span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-3">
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
        <EditField label="활동" colSpan>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
      </div>

      <div className="flex items-center gap-2 pt-1 pb-1">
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

      <button
        onClick={submit}
        disabled={saving || picked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : picked.size > 0 ? `${picked.size}곳 등록` : '등록'}
      </button>
    </div>
  );
}
