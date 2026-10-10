/**
 * 다른 단체와 합치기.
 *
 * 단체에 유형이 하나뿐이던 시절, 같은 단체를 유형마다 따로 등록해 두었다(예: "미누플레르"가
 * 상가로 한 번, 유관기관으로 한 번). 유형을 여러 개 붙일 수 있게 된 뒤(2026-10-10) 이미 나뉜
 * 것을 하나로 합친다.
 *
 * - 지금 보고 있는 단체가 **남는다**. 고른 단체의 실적·유형이 이쪽으로 옮겨지고 고른 단체는 지워진다.
 * - 이름이 같다고 저절로 고르지 않는다 — 동네가 다른 같은 이름의 가게가 있을 수 있다.
 *   이름이 같은 단체를 맨 위에 보여줄 뿐이다.
 * - 되돌리기 어려우므로 서버 미리보기(옮길 실적·겹치는 실적·더해질 유형)를 보여준 뒤에만 실행한다.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import { getPartners, previewPartnerMerge, mergePartners } from '../../lib/api/partners';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { matchesSearch } from '../../lib/searchMatch';
import { partnerTypeNames, type Partner, type PartnerMergePlan } from '../../types/partner';

const FIELD_LABEL: Record<string, string> = { contactName: '담당자', phone: '연락처' };

export function PartnerMergeModal({
  keep,
  onClose,
  onMerged,
}: {
  keep: Partner;
  onClose: () => void;
  onMerged: () => Promise<void> | void;
}) {
  const [partners, setPartners] = useState<Partner[] | null>(null);
  const [search, setSearch] = useState('');
  const [mergeId, setMergeId] = useState<string | null>(null);
  const [plan, setPlan] = useState<PartnerMergePlan | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [merging, setMerging] = useState(false);
  // 빠르게 다른 단체를 고르면 미리보기가 겹친다 — 마지막으로 고른 것의 응답만 반영한다.
  const latestPick = useRef<string | null>(null);

  // 비활성 단체도 합칠 수 있어야 한다 — 예전에 쓰다 접어 둔 중복이 흔하다.
  useEffect(() => {
    let alive = true;
    getPartners()
      .then((list) => { if (alive) setPartners(list); })
      .catch((err) => toast.error(getApiErrorMessage(err, '단체 목록을 불러오지 못했습니다.')));
    return () => { alive = false; };
  }, []);

  // 이름이 같은 단체를 먼저, 그다음 이름순.
  const candidates = useMemo(() => {
    const list = (partners ?? []).filter((p) => p.id !== keep.id && matchesSearch(search, p.name, partnerTypeNames(p)));
    const same = (p: Partner) => (p.name.trim() === keep.name.trim() ? 0 : 1);
    return list.sort((a, b) => same(a) - same(b) || a.name.localeCompare(b.name, 'ko'));
  }, [partners, keep, search]);

  async function pick(id: string) {
    latestPick.current = id;
    setMergeId(id);
    setPlan(null);
    setPreviewing(true);
    try {
      const next = await previewPartnerMerge({ keepId: keep.id, mergeId: id });
      if (latestPick.current === id) setPlan(next);
    } catch (err) {
      if (latestPick.current !== id) return;
      toast.error(getApiErrorMessage(err, '합치기 미리보기를 불러오지 못했습니다.'));
      setMergeId(null);
    } finally {
      if (latestPick.current === id) setPreviewing(false);
    }
  }

  async function submit() {
    if (!mergeId || !plan) return;
    setMerging(true);
    try {
      const result = await mergePartners({ keepId: keep.id, mergeId });
      toast.success(`"${result.mergeName}"을(를) 합쳤습니다 · 실적 ${result.performanceRecordsMoved}건 옮김`);
      await onMerged();
      onClose();
    } catch (err) {
      toast.error(getApiErrorMessage(err, '합치지 못했습니다.'));
    } finally {
      setMerging(false);
    }
  }

  const picked = candidates.find((p) => p.id === mergeId) ?? partners?.find((p) => p.id === mergeId);

  return (
    <Modal open onClose={onClose} disableClose={merging} title="다른 단체와 합치기" size="lg">
      <div className="p-5 space-y-3">
        <p className="text-sm text-surface-700 dark:text-surface-300">
          <strong className="text-surface-900 dark:text-surface-100">{keep.name}</strong>
          <span className="text-surface-500"> ({partnerTypeNames(keep) || '유형 없음'})</span>에 합칠 단체를 고르세요.
          고른 단체의 실적과 유형이 이쪽으로 옮겨지고, 고른 단체는 삭제됩니다.
        </p>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="단체명·유형으로 찾기"
          aria-label="합칠 단체 찾기"
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />

        <div role="radiogroup" aria-label="합칠 단체" className="max-h-60 overflow-y-auto border border-surface-200 dark:border-surface-700 rounded divide-y divide-surface-100 dark:divide-surface-800">
          {partners === null && <p className="px-3 py-4 text-xs text-surface-500 text-center">불러오는 중…</p>}
          {partners !== null && candidates.length === 0 && (
            <p className="px-3 py-4 text-xs text-surface-500 text-center">합칠 단체가 없습니다.</p>
          )}
          {candidates.map((p) => {
            const sameName = p.name.trim() === keep.name.trim();
            return (
              <label
                key={p.id}
                className={`flex items-center gap-3 min-h-12 px-3 py-2 cursor-pointer ${
                  mergeId === p.id ? 'bg-primary-50 dark:bg-primary-900/20' : 'hover:bg-surface-50 dark:hover:bg-surface-800/50'
                }`}
              >
                <input
                  type="radio"
                  name="partner-merge-target"
                  checked={mergeId === p.id}
                  onChange={() => void pick(p.id)}
                  disabled={merging}
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm text-surface-900 dark:text-surface-100 truncate">
                    {p.name}
                    {sameName && <span className="ml-1.5 text-[11px] text-accent-700 dark:text-accent-300">이름 같음</span>}
                  </span>
                  <span className="block text-xs text-surface-500 truncate">
                    {partnerTypeNames(p) || '유형 없음'}
                    {!p.isActive && ' · 비활성'}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {previewing && <p className="text-xs text-surface-500">무엇이 옮겨지는지 확인하는 중…</p>}

        {plan && picked && (
          <div className="rounded border border-surface-200 dark:border-surface-700 bg-surface-50 dark:bg-surface-800/50 p-3 text-sm space-y-1 text-surface-700 dark:text-surface-300">
            <p>
              <strong className="text-surface-900 dark:text-surface-100">{plan.mergeName}</strong>의 실적{' '}
              <strong className="text-surface-900 dark:text-surface-100">{plan.performanceRecordsMoved}건</strong>을 옮깁니다.
            </p>
            {plan.performanceRecordsDropped > 0 && (
              <p className="text-amber-700 dark:text-amber-400">
                같은 날 같은 사업에 두 단체 실적이 모두 있는 {plan.performanceRecordsDropped}건은 남길 쪽 것만 두고
                옮겨 오는 쪽을 삭제 처리합니다.
              </p>
            )}
            {plan.typesAdded.length > 0 && (
              <p>유형 추가: {plan.typesAdded.map((t) => t.name).join(' · ')}</p>
            )}
            {plan.fieldsFilled.length > 0 && (
              <p>빈 칸 채움: {plan.fieldsFilled.map((f) => FIELD_LABEL[f] ?? f).join(' · ')}</p>
            )}
            <p className="text-xs text-surface-500">합친 뒤에는 되돌릴 수 없습니다.</p>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={merging}
            className="min-h-12 px-4 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
          >
            취소
          </button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!plan || previewing || merging}
            className="min-h-12 px-4 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:bg-surface-300 dark:disabled:bg-surface-700 disabled:text-surface-500 text-white"
          >
            {merging ? '합치는 중…' : '합치기'}
          </button>
        </div>
      </div>
    </Modal>
  );
}
