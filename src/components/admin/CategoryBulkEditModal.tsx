import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import type { CategoryMetaPatch } from '../../lib/api/categories';
import { getUsers, type ApiUser } from '../../lib/api/users';
import { getMasterItems } from '../../lib/api/master';
import type { MasterItem } from '../../types/master';
import { AssigneePicker, TeamPicker } from './CategoryTreePickers';

interface Props {
  open: boolean;
  count: number; // 선택된 사업 수
  submitting: boolean;
  onClose: () => void;
  onSubmit: (patch: CategoryMetaPatch) => void;
}

type TriState = 'keep' | 'a' | 'b';

// 목표치 입력 한 칸 — "변경" 체크 시에만 값 반영, 빈 값이면 미설정(null).
function TargetField({
  label,
  enabled,
  value,
  onToggle,
  onChange,
}: {
  label: string;
  enabled: boolean;
  value: string;
  onToggle: (v: boolean) => void;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <label className="flex items-center gap-2 w-32 shrink-0 text-sm text-surface-700 dark:text-surface-300">
        <input
          type="checkbox"
          className="w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500"
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
        />
        {label}
      </label>
      <input
        type="number"
        min={0}
        inputMode="numeric"
        disabled={!enabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={enabled ? '값 입력 (비우면 미설정)' : '변경 안 함'}
        className="flex-1 px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 disabled:opacity-50 disabled:bg-surface-50 dark:disabled:bg-surface-900"
      />
    </div>
  );
}

// 3지선다 (그대로 / A / B) — 무료유료·활성 상태용
function TriSelect({
  label,
  value,
  onChange,
  optA,
  optB,
}: {
  label: string;
  value: TriState;
  onChange: (v: TriState) => void;
  optA: string;
  optB: string;
}) {
  const btn = (v: TriState, text: string) => (
    <button
      type="button"
      onClick={() => onChange(v)}
      className={`px-3 py-1.5 text-sm font-medium rounded border transition-colors ${
        value === v
          ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
          : 'border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'
      }`}
    >
      {text}
    </button>
  );
  return (
    <div className="flex items-center gap-3">
      <span className="w-32 shrink-0 text-sm text-surface-700 dark:text-surface-300">{label}</span>
      <div className="flex gap-2">
        {btn('keep', '그대로')}
        {btn('a', optA)}
        {btn('b', optB)}
      </div>
    </div>
  );
}

type AssigneeMode = 'keep' | 'replace' | 'add' | 'clear';

const ASSIGNEE_MODES: Array<{ key: AssigneeMode; label: string; hint: string }> = [
  { key: 'keep', label: '그대로', hint: '담당자를 건드리지 않습니다.' },
  { key: 'replace', label: '이 담당자로 지정', hint: '선택한 사업의 기존 담당자를 지우고 아래 담당자로 바꿉니다.' },
  { key: 'add', label: '기존에 추가', hint: '기존 담당자를 두고 아래 담당자를 더합니다.' },
  { key: 'clear', label: '담당 해제', hint: '담당자를 모두 비웁니다 — 모든 강사가 입력할 수 있게 됩니다.' },
];

export default function CategoryBulkEditModal({ open, count, submitting, onClose, onSubmit }: Props) {
  const [paid, setPaid] = useState<TriState>('keep');
  const [active, setActive] = useState<TriState>('keep');
  const [assigneeMode, setAssigneeMode] = useState<AssigneeMode>('keep');
  const [assignedUserIds, setAssignedUserIds] = useState<string[]>([]);
  const [assignedTeamIds, setAssignedTeamIds] = useState<string[]>([]);
  const [users, setUsers] = useState<ApiUser[]>([]);
  const [teams, setTeams] = useState<MasterItem[]>([]);
  const [tcOn, setTcOn] = useState(false);
  const [tc, setTc] = useState('');
  const [tuOn, setTuOn] = useState(false);
  const [tu, setTu] = useState('');
  const [ttOn, setTtOn] = useState(false);
  const [tt, setTt] = useState('');

  // 모달이 열릴 때마다 폼을 초기화한다(직전 입력값 잔상 방지).
  useEffect(() => {
    if (open) {
      setPaid('keep'); setActive('keep');
      setTcOn(false); setTc('');
      setTuOn(false); setTu('');
      setTtOn(false); setTt('');
      setAssigneeMode('keep');
      setAssignedUserIds([]);
      setAssignedTeamIds([]);
    }
  }, [open]);

  // 담당자 선택지 — 모달을 처음 열 때 한 번만 불러온다.
  useEffect(() => {
    if (!open || users.length > 0) return;
    getUsers()
      .then((rows) => setUsers(rows.filter((u) => u.organizationId && u.status === 'active')))
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    getMasterItems('teams')
      .then(setTeams)
      .catch(() => {});
  }, [open, users.length]);

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  // 목표치 파싱 — 빈 값이면 null(미설정), 값이 있으면 0 이상 정수만 허용
  const parseTarget = (raw: string): { ok: boolean; value: number | null } => {
    const s = raw.trim();
    if (s === '') return { ok: true, value: null };
    if (!/^\d+$/.test(s)) return { ok: false, value: null };
    return { ok: true, value: Number(s) };
  };

  const { patch, hasChange, invalid } = useMemo(() => {
    const p: CategoryMetaPatch = {};
    let bad = false;
    if (paid !== 'keep') p.isPaid = paid === 'b'; // a=무료(false), b=유료(true)
    if (active !== 'keep') p.isActive = active === 'a'; // a=활성(true), b=비활성(false)
    if (tcOn) { const r = parseTarget(tc); if (!r.ok) bad = true; else p.targetCount = r.value; }
    if (tuOn) { const r = parseTarget(tu); if (!r.ok) bad = true; else p.targetUniquePeople = r.value; }
    if (ttOn) { const r = parseTarget(tt); if (!r.ok) bad = true; else p.targetTotalPeople = r.value; }
    if (assigneeMode === 'clear') {
      p.assigneeMode = 'clear';
    } else if (assigneeMode === 'replace' || assigneeMode === 'add') {
      p.assigneeMode = assigneeMode;
      p.assignedUserIds = assignedUserIds;
      p.assignedTeamIds = assignedTeamIds;
    }
    return { patch: p, hasChange: Object.keys(p).length > 0, invalid: bad };
  }, [paid, active, tcOn, tc, tuOn, tu, ttOn, tt, assigneeMode, assignedUserIds, assignedTeamIds]);

  // 지정·추가인데 아무도 안 골랐으면 서버가 400으로 막는다 — 그 전에 걸러 이유를 알려준다.
  const needsAssignee =
    (assigneeMode === 'replace' || assigneeMode === 'add') &&
    assignedUserIds.length === 0 &&
    assignedTeamIds.length === 0;

  if (!open) return null;

  const handleSubmit = () => {
    if (invalid) {
      toast.error('목표치는 0 이상의 숫자만 입력할 수 있습니다.');
      return;
    }
    if (needsAssignee) {
      toast.error('지정할 담당자를 한 명 이상 선택해주세요. 모두 비우려면 "담당 해제"를 고르세요.');
      return;
    }
    if (!hasChange) {
      toast.error('변경할 항목을 하나 이상 선택해주세요.');
      return;
    }
    onSubmit(patch);
  };

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={handleClose}
    >
      <div
        className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 bg-primary-600 text-white">
          <h2 className="text-base font-semibold">선택 사업 일괄 수정 · {count}개</h2>
          <button onClick={handleClose} disabled={submitting} className="hover:bg-white/10 rounded p-1" aria-label="닫기">×</button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4">
          <p className="text-sm text-surface-500">
            변경할 항목만 지정하세요. <strong className="text-surface-700 dark:text-surface-300">'그대로'</strong>이거나 체크하지 않은 항목은 기존 값을 유지합니다.
          </p>

          <TriSelect label="무료 / 유료" value={paid} onChange={setPaid} optA="무료" optB="유료" />
          <TriSelect label="활성 상태" value={active} onChange={setActive} optA="활성" optB="비활성" />

          {/* 담당자 일괄 지정 — 사업마다 상세로 들어가 지정하던 것을 한 번에 끝낸다 */}
          <div className="border-t border-surface-200 dark:border-surface-700 pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">담당자</p>
              {(assigneeMode === 'replace' || assigneeMode === 'add') && (
                <span className="text-xs text-surface-500">
                  개인 {assignedUserIds.length}명 · 팀 {assignedTeamIds.length}개
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {ASSIGNEE_MODES.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setAssigneeMode(m.key)}
                  className={`px-3 py-1.5 text-sm font-medium rounded border transition-colors ${
                    assigneeMode === m.key
                      ? 'border-primary-500 bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                      : 'border-surface-300 dark:border-surface-600 text-surface-600 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-surface-500">
              {ASSIGNEE_MODES.find((m) => m.key === assigneeMode)?.hint}
            </p>

            {(assigneeMode === 'replace' || assigneeMode === 'add') && (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5">개인 담당자</p>
                  <AssigneePicker
                    users={users}
                    selectedIds={assignedUserIds}
                    onChange={setAssignedUserIds}
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5">담당 팀</p>
                  <TeamPicker
                    teams={teams}
                    selectedIds={assignedTeamIds}
                    onChange={setAssignedTeamIds}
                  />
                </div>
                {needsAssignee && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">
                    지정할 담당자를 한 명 이상 골라주세요. 모두 비우려면 「담당 해제」를 쓰세요.
                  </p>
                )}
              </div>
            )}

            {assigneeMode === 'clear' && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                선택한 {count}개 사업의 담당자가 모두 지워집니다. 담당 미지정 사업은 모든 강사가 실적을 입력할 수 있습니다.
              </p>
            )}
          </div>

          <div className="border-t border-surface-200 dark:border-surface-700 pt-4 space-y-3">
            <TargetField label="목표 회수" enabled={tcOn} value={tc} onToggle={setTcOn} onChange={setTc} />
            <TargetField label="목표 실인원" enabled={tuOn} value={tu} onToggle={setTuOn} onChange={setTu} />
            <TargetField label="목표 연인원" enabled={ttOn} value={tt} onToggle={setTtOn} onChange={setTt} />
            <p className="text-xs text-surface-500">목표치는 체크한 항목만 반영되며, 값을 비우면 미설정(공란) 처리됩니다.</p>
          </div>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-surface-200 dark:border-surface-700">
          <button
            onClick={handleClose}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
          >
            취소
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting || !hasChange || needsAssignee}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50"
          >
            {submitting && (
              <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
              </svg>
            )}
            {submitting ? '수정 중...' : `${count}개 사업 수정`}
          </button>
        </div>
      </div>
    </div>
  );
}
