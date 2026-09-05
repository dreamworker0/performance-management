/**
 * ClientDuplicateModal — 중복 이용자 정리
 *
 * 2026-09-06 현장 제보로 이름+생년월일이 같은 사람이 여러 번 등록돼 있는 것이 드러났다.
 * 그 중복은 통계에도 번진다 — clientId 가 다르면 실인원이 두 명으로 세진다.
 *
 * ── 되돌릴 수 없는 화면이다. 그래서 이렇게 만든다 ────────────────────
 * 1. **미리보기를 반드시 거친다.** 몇 건이 옮겨지고 몇 건이 지워지는지 보기 전에는
 *    병합 버튼이 나오지 않는다.
 * 2. **남길 사람을 사람이 고른다.** 기본값은 기록이 가장 많은 쪽으로 제안하되,
 *    자동으로 실행하지 않는다.
 * 3. **지워지는 것을 숨기지 않는다.** 같은 사업·날짜·회차가 겹치면 한 건만 남는데,
 *    그 수를 눈에 띄게 적고 0이 아니면 색을 달리한다.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import Modal from '../common/Modal';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import {
  getDuplicateClientGroups,
  previewClientMerge,
  mergeClients,
  type DuplicateGroup,
  type MergePlan,
} from '../../lib/api/clients';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 병합이 끝나 목록을 다시 불러와야 할 때. */
  onMerged: () => void;
}

/** 기록이 가장 많은 사람을 남길 후보로 제안한다 — 옮길 것이 가장 적어진다. */
function suggestKeeper(group: DuplicateGroup): string {
  const active = group.clients.filter((c) => c.status === 'active');
  const pool = active.length > 0 ? active : group.clients;
  return pool.reduce((best, c) =>
    c.performanceRecordCount + c.counselingRecordCount >
    best.performanceRecordCount + best.counselingRecordCount
      ? c
      : best,
  ).id;
}

export default function ClientDuplicateModal({ open, onClose, onMerged }: Props) {
  const [groups, setGroups] = useState<DuplicateGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [keepers, setKeepers] = useState<Record<string, string>>({});
  const [plan, setPlan] = useState<{ groupKey: string; plan: MergePlan } | null>(null);
  const [busy, setBusy] = useState(false);

  const groupKeyOf = (g: DuplicateGroup) => `${g.name}#${g.birthDate}`;

  const load = async () => {
    setLoading(true);
    try {
      const { groups: found } = await getDuplicateClientGroups();
      setGroups(found);
      setKeepers(Object.fromEntries(found.map((g) => [groupKeyOf(g), suggestKeeper(g)])));
      setPlan(null);
    } catch (err) {
      toast.error(getApiErrorMessage(err, '중복 목록을 불러오지 못했습니다.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
    // open 이 바뀔 때만 다시 부른다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function mergeTargets(g: DuplicateGroup): string[] {
    const keepId = keepers[groupKeyOf(g)];
    // 이미 병합해 종결해 둔 것은 다시 건드리지 않는다.
    return g.clients.filter((c) => c.id !== keepId && c.status === 'active').map((c) => c.id);
  }

  async function handlePreview(g: DuplicateGroup) {
    const keepId = keepers[groupKeyOf(g)];
    const mergeIds = mergeTargets(g);
    if (!keepId || mergeIds.length === 0) return;

    setBusy(true);
    try {
      const result = await previewClientMerge({ keepId, mergeIds });
      setPlan({ groupKey: groupKeyOf(g), plan: result });
    } catch (err) {
      toast.error(getApiErrorMessage(err, '미리보기에 실패했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleMerge(g: DuplicateGroup) {
    const keepId = keepers[groupKeyOf(g)];
    const mergeIds = mergeTargets(g);
    if (!keepId || mergeIds.length === 0) return;

    setBusy(true);
    try {
      const result = await mergeClients({ keepId, mergeIds });
      toast.success(
        `${g.name} 님 ${mergeIds.length}건을 병합했습니다. 실적 ${result.performanceRecordsMoved}건 이동` +
          (result.performanceRecordsDropped > 0 ? ` · 중복 ${result.performanceRecordsDropped}건 정리` : ''),
      );
      onMerged();
      await load();
    } catch (err) {
      toast.error(getApiErrorMessage(err, '병합에 실패했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="중복 이용자 정리" size="4xl" disableClose={busy}>
      <div className="p-5 overflow-y-auto space-y-4">
        <p className="text-sm text-surface-600 dark:text-surface-400">
          <strong>이름과 생년월일이 모두 같은</strong> 이용자를 묶어 보여줍니다. 이름만 같은 사람은
          동명이인일 수 있어 넣지 않습니다. 남길 이용자를 고르면 나머지의 실적·상담·등록 명단이
          그쪽으로 옮겨지고, 옮겨진 쪽은 <strong>삭제되지 않고 종결</strong>됩니다.
        </p>

        {loading ? (
          <p className="text-sm text-surface-500 py-8 text-center">불러오는 중…</p>
        ) : groups.length === 0 ? (
          <p className="text-sm text-surface-500 py-8 text-center">
            이름·생년월일이 같은 이용자가 없습니다.
          </p>
        ) : (
          <>
            <p className="text-sm font-medium text-surface-900 dark:text-surface-100">
              중복 후보 {groups.length}묶음
            </p>

            {groups.map((g) => {
              const key = groupKeyOf(g);
              const keepId = keepers[key];
              const targets = mergeTargets(g);
              const shown = plan?.groupKey === key ? plan.plan : null;

              return (
                <section
                  key={key}
                  className="border border-surface-200 dark:border-surface-700 rounded-lg p-4 space-y-3"
                >
                  <h3 className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                    {g.name}
                    <span className="ml-2 font-normal text-surface-500">{g.birthDate}</span>
                    <span className="ml-2 text-xs font-normal text-surface-500">
                      {g.clients.length}건
                    </span>
                  </h3>

                  <ul className="space-y-1.5">
                    {g.clients.map((c) => (
                      <li key={c.id}>
                        <label
                          className={`flex items-center gap-2 text-sm px-2 py-1.5 rounded cursor-pointer ${
                            c.status !== 'active' ? 'opacity-60' : ''
                          } ${keepId === c.id ? 'bg-primary-50 dark:bg-primary-900/30' : ''}`}
                        >
                          <input
                            type="radio"
                            name={`keep-${key}`}
                            checked={keepId === c.id}
                            disabled={c.status !== 'active'}
                            onChange={() => {
                              setKeepers((prev) => ({ ...prev, [key]: c.id }));
                              setPlan(null); // 남길 사람이 바뀌면 미리보기를 무효로 만든다
                            }}
                          />
                          <span className="font-medium">{c.clientNumber}</span>
                          {c.phone && <span className="text-surface-500">{c.phone}</span>}
                          <span className="text-surface-500">
                            실적 {c.performanceRecordCount}건 · 상담 {c.counselingRecordCount}건
                          </span>
                          {c.status !== 'active' && (
                            <span className="text-xs text-surface-500">(종결)</span>
                          )}
                          {keepId === c.id && (
                            <span className="ml-auto text-xs font-semibold text-primary-600 dark:text-primary-400">
                              남길 이용자
                            </span>
                          )}
                        </label>
                      </li>
                    ))}
                  </ul>

                  {shown && (
                    <div className="text-sm bg-surface-50 dark:bg-surface-800/50 rounded p-3 space-y-1">
                      <p className="font-medium text-surface-900 dark:text-surface-100">
                        병합하면 이렇게 됩니다
                      </p>
                      <p>실적 {shown.performanceRecordsMoved}건 이동</p>
                      {shown.performanceRecordsDropped > 0 && (
                        // 지워지는 것은 숨기지 않는다.
                        <p className="text-amber-700 dark:text-amber-400 font-medium">
                          같은 사업·날짜·회차가 겹치는 실적 {shown.performanceRecordsDropped}건은
                          한 건만 남고 나머지가 지워집니다
                        </p>
                      )}
                      <p>상담 {shown.counselingRecordsMoved}건 이동</p>
                      <p>
                        등록 명단 {shown.enrollmentsMoved}건 이동
                        {shown.enrollmentsDropped > 0 && ` · 중복 ${shown.enrollmentsDropped}건 정리`}
                      </p>
                      {shown.profileFieldsFilled.length > 0 && (
                        <p>빈 프로필 항목 {shown.profileFieldsFilled.length}개를 채웁니다</p>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {/* 미리보기를 거치기 전에는 병합 버튼이 나오지 않는다. */}
                    {shown ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleMerge(g)}
                        className="px-3 py-1.5 text-sm font-medium rounded bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                      >
                        {targets.length}건 병합 (되돌릴 수 없음)
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy || targets.length === 0}
                        onClick={() => void handlePreview(g)}
                        className="px-3 py-1.5 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
                      >
                        병합하면 어떻게 되는지 보기
                      </button>
                    )}
                    {shown && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPlan(null)}
                        className="px-3 py-1.5 text-sm text-surface-500 hover:text-surface-700 dark:hover:text-surface-300"
                      >
                        취소
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </>
        )}
      </div>
    </Modal>
  );
}
