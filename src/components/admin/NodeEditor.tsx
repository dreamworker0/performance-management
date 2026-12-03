import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { updateCategory } from '../../lib/api/categories';
import { useAuth } from '../../hooks/useAuth';
import type { CategoryNode } from '../../types/category';
import { getUsers, type ApiUser } from '../../lib/api/users';
import { getMasterItems } from '../../lib/api/master';
import type { MasterItem } from '../../types/master';
import {
  LEVEL_CHIP_STYLE,
  sanitizeName,
  suggestionsForLevel,
  NumberField,
  ReadOnlyField,
  AssigneePicker,
  TeamPicker,
  ComboInput,
} from './CategoryTreeHelpers';

export interface NodeEditorProps {
  node: CategoryNode;
  ancestors: CategoryNode[]; // 1단계부터 자기 자신까지의 체인
  flatNodes: CategoryNode[];
  maxLevel: number;
  labelOf: (level: number) => string;
  onSaved: () => Promise<void> | void;
  onClose: () => void;
  onAddChild: () => void;
  onDelete: () => void;
  /** 다른 상위 항목 아래로 옮기기 (관리자 전용) */
  onMove: () => void;
}

export default function NodeEditor({
  node,
  ancestors,
  flatNodes,
  maxLevel,
  labelOf,
  onSaved,
  onClose,
  onAddChild,
  onDelete,
  onMove,
}: NodeEditorProps) {
  const [names, setNames] = useState<string[]>(() => ancestors.map((a) => a.name));
  const [targetCount, setTargetCount] = useState(node.targetCount?.toString() ?? '');
  const [targetUniquePeople, setTargetUniquePeople] = useState(node.targetUniquePeople?.toString() ?? '');
  const [targetTotalPeople, setTargetTotalPeople] = useState(node.targetTotalPeople?.toString() ?? '');
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>(() => [...node.assignedUserIds]);
  const [assignedTeamIds, setAssignedTeamIds] = useState<string[]>(() => [...node.assignedTeamIds]);
  const [isMealService, setIsMealService] = useState(node.isMealService ?? false);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [teams, setTeams] = useState<MasterItem[]>([]);
  const [saving, setSaving] = useState(false);
  // 우측 패널은 기본 '보기' 상태로 열고, '수정' 버튼을 눌러야 편집 가능하다.
  const [mode, setMode] = useState<'view' | 'edit'>('view');

  // 팀장은 자기 팀 사업의 메타(목표·개인 담당자·급식)만 수정 가능.
  // 이름(트리 골격)·담당 팀 배정·하위 추가·삭제는 관리자 전용.
  const { userData } = useAuth();
  const isAdmin = userData?.role === 'admin' || userData?.role === 'superAdmin';

  // 같은 기관 직원 목록 + 팀 목록을 한 번만 로드 (담당자 선택용)
  useEffect(() => {
    getUsers()
      .then((rows) =>
        setUsers(rows.filter((u) => u.organizationId && u.status === 'active')),
      )
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    getMasterItems('teams')
      .then(setTeams)
      .catch(() => {});
  }, []);

  // reload 후 같은 노드라도 path/이름이 바뀐 새 객체가 들어오면 폼을 동기화하고 보기 모드로 복귀
  useEffect(() => {
    setNames(ancestors.map((a) => a.name));
    setTargetCount(node.targetCount?.toString() ?? '');
    setTargetUniquePeople(node.targetUniquePeople?.toString() ?? '');
    setTargetTotalPeople(node.targetTotalPeople?.toString() ?? '');
    setAssignedUserIds([...node.assignedUserIds]);
    setAssignedTeamIds([...node.assignedTeamIds]);
    setIsMealService(node.isMealService ?? false);
    setMode('view');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, node.updatedAt, ancestors.length]);

  const dirty = useMemo(() => {
    if (ancestors.length !== names.length) return true;
    if (ancestors.some((a, i) => (names[i] ?? '').trim() !== a.name)) return true;
    if ((node.targetCount?.toString() ?? '') !== targetCount) return true;
    if ((node.targetUniquePeople?.toString() ?? '') !== targetUniquePeople) return true;
    if ((node.targetTotalPeople?.toString() ?? '') !== targetTotalPeople) return true;
    // 담당자 목록 비교 (순서 무관, 집합 비교)
    const origUserSet = new Set(node.assignedUserIds);
    if (origUserSet.size !== assignedUserIds.length) return true;
    if (assignedUserIds.some((id) => !origUserSet.has(id))) return true;
    const origTeamSet = new Set(node.assignedTeamIds);
    if (origTeamSet.size !== assignedTeamIds.length) return true;
    if (assignedTeamIds.some((id) => !origTeamSet.has(id))) return true;
    if ((node.isMealService ?? false) !== isMealService) return true;
    return false;
  }, [
    ancestors,
    names,
    targetCount,
    targetUniquePeople,
    targetTotalPeople,
    assignedUserIds,
    assignedTeamIds,
    node,
    isMealService,
  ]);

  function resetForm() {
    setNames(ancestors.map((a) => a.name));
    setTargetCount(node.targetCount?.toString() ?? '');
    setTargetUniquePeople(node.targetUniquePeople?.toString() ?? '');
    setTargetTotalPeople(node.targetTotalPeople?.toString() ?? '');
    setAssignedUserIds([...node.assignedUserIds]);
    setAssignedTeamIds([...node.assignedTeamIds]);
    setIsMealService(node.isMealService ?? false);
  }

  function enterEdit() {
    resetForm();
    setMode('edit');
  }

  function cancelEdit() {
    resetForm();
    setMode('view');
  }

  async function handleSave() {
    const trimmed = names.map((s) => s.trim());
    if (trimmed.some((s) => !s)) {
      toast.error('모든 단계의 이름을 입력해주세요.');
      return;
    }
    setSaving(true);
    try {
      // 이름 변경(트리 path 갱신)은 관리자만. 팀장은 백엔드에서도 차단된다.
      if (isAdmin) {
        // 상위 → 하위 순서로 이름 변경된 단계만 patch
        for (let i = 0; i < ancestors.length; i++) {
          const orig = ancestors[i].name;
          const next = trimmed[i];
          if (next !== orig) {
            await updateCategory(ancestors[i].id, { name: next });
          }
        }
      }
      if (node.isLeaf) {
        await updateCategory(node.id, {
          targetCount: targetCount ? Number(targetCount) : null,
          targetUniquePeople: targetUniquePeople ? Number(targetUniquePeople) : null,
          targetTotalPeople: targetTotalPeople ? Number(targetTotalPeople) : null,
          assignedUserIds,
          // 담당 팀 배정은 관리자만. 팀장 payload에서는 제외(백엔드 가드와 정합).
          ...(isAdmin ? { assignedTeamIds } : {}),
          isMealService,
        });
      }
      toast.success('저장되었습니다.');
      setMode('view');
      await onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '저장에 실패했습니다.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="border border-surface-200 dark:border-surface-700 rounded-lg bg-white dark:bg-surface-900 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${LEVEL_CHIP_STYLE[node.level] ?? 'bg-surface-200 text-surface-700'}`}>
            {labelOf(node.level)}
          </span>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">{node.name}</p>
        </div>
        <button
          onClick={onClose}
          className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-lg leading-none px-1"
          title="닫기"
        >
          ×
        </button>
      </div>

      <div className="p-4 space-y-5">
        {/* 경로 + 저장/취소 */}
        <div>
          <p className="text-xs text-surface-500">
            {node.fiscalYear}년도 · {labelOf(node.level)} ({node.level}/{maxLevel}단계)
          </p>
          <div className="mt-3 flex justify-end gap-2">
            {mode === 'edit' ? (
              <>
                <button
                  onClick={cancelEdit}
                  disabled={saving}
                  className="text-xs px-3 py-1.5 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 text-surface-900 dark:text-surface-100 rounded disabled:opacity-50 font-medium"
                >
                  취소
                </button>
                <button
                  onClick={handleSave}
                  disabled={saving || !dirty}
                  className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded disabled:opacity-50 font-medium"
                >
                  {saving ? '저장 중...' : '저장'}
                </button>
              </>
            ) : (
              <button
                onClick={enterEdit}
                className="text-xs px-3 py-1.5 bg-primary-600 hover:bg-primary-700 text-white rounded font-medium flex items-center gap-1.5"
              >
                ✎ 수정
              </button>
            )}
          </div>
        </div>

        {/* 기본 정보 — 전체 단계(maxLevel) 슬롯을 모두 표시. 미생성 하위 단계는 안내. */}
        <section>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">기본 정보</p>
          <div className="space-y-3">
            {Array.from({ length: maxLevel }, (_, i) => {
              const level = i + 1;
              const ancestor = ancestors[i];
              if (ancestor) {
                const options = suggestionsForLevel(flatNodes, names, level);
                return (
                  <div key={ancestor.id}>
                    <label className="flex items-center gap-2 text-xs text-surface-500 mb-1">
                      <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[ancestor.level] ?? 'bg-surface-200 text-surface-700'}`}>
                        {labelOf(ancestor.level)}
                      </span>
                      {ancestor.id === node.id && (
                        <span className="text-[10px] text-primary-600 dark:text-primary-400 font-semibold">선택 항목</span>
                      )}
                    </label>
                    {mode === 'edit' && isAdmin ? (
                      <ComboInput
                        value={names[i] ?? ''}
                        onChange={(v) => {
                          const cleaned = sanitizeName(v);
                          setNames((prev) => prev.map((cur, j) => (i === j ? cleaned : cur)));
                        }}
                        options={options}
                        placeholder="선택"
                      />
                    ) : (
                      <p className="px-2 py-1.5 text-sm text-surface-900 dark:text-surface-100">
                        {ancestor.name}
                      </p>
                    )}
                  </div>
                );
              }
              // 미생성 하위 단계: 비활성 placeholder + 안내
              return (
                <div key={`empty-${level}`} className="opacity-70">
                  <label className="flex items-center gap-2 text-xs text-surface-500 mb-1">
                    <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[level] ?? 'bg-surface-200 text-surface-700'}`}>
                      {labelOf(level)}
                    </span>
                    <span className="text-[10px] text-surface-400 dark:text-surface-500 font-medium">미생성</span>
                  </label>
                  <div className="px-2 py-1.5 border border-dashed border-surface-300 dark:border-surface-600 rounded bg-surface-50 dark:bg-surface-800/40 text-xs text-surface-500 dark:text-surface-400">
                    아직 만들어지지 않은 단계입니다. 아래 「+ 하위 {labelOf(node.level + 1)} 추가」로 만드세요.
                  </div>
                </div>
              );
            })}
            {mode === 'edit' && isAdmin && ancestors.length > 1 && (
              <p className="text-[11px] text-surface-500">
                상위 단계 이름을 바꾸면 그 단계를 공유하는 다른 사업의 경로도 함께 갱신됩니다.
                이 항목만 다른 분류로 옮기려면 아래 「분류 옮기기」를 쓰세요.
              </p>
            )}
          </div>
        </section>

        {/* 사업 메타 (leaf 전용) — 목표값만 노출 */}
        {node.isLeaf && (
          <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
            <div className="flex items-center justify-between mb-2 mt-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">사업 메타</p>
              <span className="text-xs text-surface-500">leaf 전용</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {mode === 'edit' ? (
                <>
                  <NumberField label="목표 회수" value={targetCount} onChange={setTargetCount} />
                  <NumberField label="목표 실인원" value={targetUniquePeople} onChange={setTargetUniquePeople} />
                  <NumberField label="목표 연인원" value={targetTotalPeople} onChange={setTargetTotalPeople} />
                </>
              ) : (
                <>
                  <ReadOnlyField label="목표 회수" value={targetCount || '-'} />
                  <ReadOnlyField label="목표 실인원" value={targetUniquePeople || '-'} />
                  <ReadOnlyField label="목표 연인원" value={targetTotalPeople || '-'} />
                </>
              )}
            </div>
          </section>
        )}

        {/* 담당자 (leaf 전용) — 개인 + 팀 선택 */}
        {node.isLeaf && (
          <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
            <div className="flex items-center justify-between mb-1 mt-3">
              <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">담당자</p>
              {/* "미지정(전원 허용)"은 지정을 안 해도 괜찮다는 뜻으로 읽혀, 담당을 비워 두는 일이 잦았다.
                  결과가 바로 드러나는 문구로 바꾸고 색으로도 구분한다. */}
              {assignedUserIds.length === 0 && assignedTeamIds.length === 0 ? (
                <span className="text-xs text-amber-600 dark:text-amber-400">
                  담당자 없음 · 모든 강사 입력 가능
                </span>
              ) : (
                <span className="text-xs text-surface-500">
                  개인 {assignedUserIds.length}명 · 팀 {assignedTeamIds.length}개
                </span>
              )}
            </div>
            <ul className="text-[11px] text-surface-500 mb-3 space-y-0.5 list-none">
              <li>• <span className="font-medium text-surface-600 dark:text-surface-400">개인 담당자</span> 지정 시 → 해당 강사만 입력 가능</li>
              <li>• <span className="font-medium text-surface-600 dark:text-surface-400">담당 팀</span> 지정 시 → 해당 팀 소속 직원 전원 입력 가능</li>
              <li>• 둘 다 지정하면 → 개인 담당자 <span className="font-medium">또는</span> 담당 팀원이면 입력 가능</li>
              <li>• 아무것도 지정하지 않으면 → 모든 강사 입력 가능</li>
              <li className="text-surface-400">관리자·팀장은 항상 입력 가능합니다.</li>
            </ul>

            {/* 개인 담당자 */}
            <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5">개인 담당자</p>
            {mode === 'edit' ? (
              <AssigneePicker
                users={users}
                selectedIds={assignedUserIds}
                onChange={setAssignedUserIds}
              />
            ) : (
              assignedUserIds.length === 0 ? (
                <p className="text-xs text-surface-400 py-1">없음</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {assignedUserIds.map((id) => {
                    const user = users.find((u) => u.id === id);
                    return (
                      <span
                        key={id}
                        className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300"
                      >
                        {user?.name ?? '(알 수 없음)'}
                      </span>
                    );
                  })}
                </div>
              )
            )}

            {/* 팀 담당자 — 배정은 관리자 전용. 팀장은 읽기 전용. */}
            <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5 mt-3">담당 팀</p>
            {mode === 'edit' && isAdmin ? (
              <TeamPicker
                teams={teams}
                selectedIds={assignedTeamIds}
                onChange={setAssignedTeamIds}
              />
            ) : (
              assignedTeamIds.length === 0 ? (
                <p className="text-xs text-surface-400 py-1">없음</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {assignedTeamIds.map((id) => {
                    const team = teams.find((t) => t.id === id);
                    return (
                      <span
                        key={id}
                        className="text-xs px-2 py-0.5 rounded-full bg-accent-100 text-accent-700 dark:bg-accent-900/30 dark:text-accent-300"
                      >
                        {team?.name ?? '(알 수 없음)'}
                      </span>
                    );
                  })}
                </div>
              )
            )}

            {/* 미지정 안내 */}
            {assignedUserIds.length === 0 && assignedTeamIds.length === 0 && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-2 flex items-center gap-1">
                <svg className="w-3 h-3 shrink-0" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                담당을 지정하지 않아 모든 강사가 이 사업에 실적을 입력할 수 있습니다. 담당 팀이나 담당자를
                지정하면 그 사람들만 입력할 수 있습니다.
              </p>
            )}
          </section>
        )}

        {/* 급식 사업 (영양사 일지 연동) — leaf 전용 */}
        {node.isLeaf && (
          <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
            <div className="flex items-center justify-between mt-3">
              <div>
                <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">🍱 급식 사업</p>
                <p className="text-[11px] text-surface-500 mt-0.5">켜면 영양사가 식단 운영일지를 입력할 수 있습니다.</p>
              </div>
              {mode === 'edit' ? (
                <button
                  type="button"
                  onClick={() => setIsMealService(!isMealService)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                    isMealService
                      ? 'bg-primary-600'
                      : 'bg-surface-300 dark:bg-surface-600'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      isMealService ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              ) : (
                <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                  isMealService
                    ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                    : 'bg-surface-200 text-surface-500 dark:bg-surface-700 dark:text-surface-400'
                }`}>
                  {isMealService ? 'ON' : 'OFF'}
                </span>
              )}
            </div>
          </section>
        )}

        {/* 액션 — 트리 골격 변경(하위 추가·삭제)은 관리자 전용 */}
        {isAdmin && (
          <div className="pt-2 border-t border-surface-200 dark:border-surface-700 space-y-2">
            {node.level < maxLevel && (
              <button
                onClick={onAddChild}
                disabled={saving}
                className="w-full px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded disabled:opacity-50"
              >
                + 하위 {labelOf(node.level + 1)} 추가
              </button>
            )}
            <button
              onClick={onMove}
              disabled={saving}
              className="w-full px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded disabled:opacity-50"
            >
              분류 옮기기
            </button>
            <button
              onClick={onDelete}
              disabled={saving}
              className="w-full px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 text-sm font-medium rounded disabled:opacity-50"
            >
              삭제
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
