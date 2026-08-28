import { useEffect } from 'react';
import { AssigneePicker, TeamPicker } from './CategoryTreePickers';
import type { UseCategoryBulkAssignResult } from '../../hooks/useCategoryBulkAssign';

/**
 * 사업 일괄 업로드·등록 화면의 담당 지정 블록.
 *
 * 등록하면서 담당을 같이 넣어, 나중에 사업마다 상세로 들어가 지정하는 일을 없앤다.
 *  - 팀명 자동 매칭: 1단계(팀명) 칸과 같은 이름의 팀을 담당팀으로
 *  - 아래에서 고른 담당팀·담당자는 이번에 등록하는 모든 행에 적용
 */
export default function CategoryBulkAssignSection({
  assign,
  levelLabel,
  disabled = false,
}: {
  assign: UseCategoryBulkAssignResult;
  /** 1단계 이름(정책에 따라 '팀명'이 아닐 수 있다) */
  levelLabel: string;
  disabled?: boolean;
}) {
  const { ensureLoaded } = assign;
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);

  const picked = assign.teamIds.length + assign.userIds.length;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
          담당 지정 <span className="text-xs font-normal text-surface-500">(선택)</span>
        </p>
        {picked > 0 && (
          <span className="text-xs text-surface-500">
            팀 {assign.teamIds.length}개 · 개인 {assign.userIds.length}명
          </span>
        )}
      </div>

      <label
        className={`flex items-start gap-2.5 p-3 rounded-lg border border-surface-200 dark:border-surface-700 ${
          disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
        }`}
      >
        <input
          type="checkbox"
          className="mt-0.5 w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500"
          checked={assign.autoMatchTeam}
          disabled={disabled}
          onChange={(e) => assign.setAutoMatchTeam(e.target.checked)}
        />
        <span className="text-xs text-surface-700 dark:text-surface-300">
          <strong className="text-surface-900 dark:text-surface-100">
            {levelLabel}과(와) 같은 이름의 팀을 담당팀으로 지정
          </strong>
          <br />
          {levelLabel} 칸에 적은 이름이 <strong>마스터 데이터 &gt; 팀</strong>에 등록된 팀 이름과 같으면 그 팀이
          담당팀이 됩니다. 이름이 맞지 않는 행은 담당팀 없이 등록됩니다.
        </span>
      </label>

      <div className="p-3 rounded-lg border border-surface-200 dark:border-surface-700 space-y-3">
        <p className="text-xs text-surface-500">
          여기서 고른 담당은 이번에 등록하는 <strong>모든 행</strong>에 함께 들어갑니다.
          자동 매칭으로 붙은 팀에 더해집니다.
        </p>
        <div>
          <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5">담당 팀</p>
          <TeamPicker teams={assign.teams} selectedIds={assign.teamIds} onChange={assign.setTeamIds} />
        </div>
        <div>
          <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1.5">개인 담당자</p>
          <AssigneePicker users={assign.users} selectedIds={assign.userIds} onChange={assign.setUserIds} />
        </div>
      </div>
    </div>
  );
}
