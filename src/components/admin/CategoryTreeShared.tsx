/* eslint-disable react-refresh/only-export-components */
/**
 * CategoryTreeShared — 순수 헬퍼 + 기본 필드/모달 (책임 단위 분리)
 */
import React from 'react';
import toast from 'react-hot-toast';
import type { CategoryNode, CategoryTreeItem } from '../../types/category';
import { useDialog } from '../../hooks/useDialog';

// FullCreateForm에서 사용하는 payload 타입
export interface FullCreatePayload {
  names: string[]; // 단계 수만큼. 빈 문자열이면 미입력
  meta: {
    isActive: boolean;
    isPaid: 'null' | 'true' | 'false';
    targetCount: string;
    targetUniquePeople: string;
    targetTotalPeople: string;
  };
}

export const LEVEL_CHIP_STYLE: Record<number, string> = {
  1: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300',
  2: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  3: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  4: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  5: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
};

// path 구분자와 충돌하므로 이름에 '/'는 허용하지 않는다.
function stripSlash(value: string): string {
  return value.replace(/\//g, '');
}

// 입력값에서 '/'를 제거하고, 제거된 경우에만 토스트로 안내한다.
export function sanitizeName(raw: string): string {
  const cleaned = stripSlash(raw);
  if (cleaned !== raw) {
    toast.error("이름에 '/'는 사용할 수 없습니다.", { id: 'category-name-slash' });
  }
  return cleaned;
}

// 같은 단계의 기존 이름 후보
export function suggestionsForLevel(
  flatNodes: CategoryNode[],
  names: string[],
  level: number,
): string[] {
  const parts = names.slice(0, level - 1).map((s) => s.trim());
  const allPartsFilled = parts.length === level - 1 && parts.every((p) => p);
  let pool: CategoryNode[];
  if (allPartsFilled) {
    const prefix = parts.length === 0 ? '/' : '/' + parts.join('/');
    pool = flatNodes.filter((n) => {
      if (n.level !== level) return false;
      const lastSlash = n.path.lastIndexOf('/');
      const parentPath = lastSlash <= 0 ? '/' : n.path.slice(0, lastSlash);
      return parentPath === prefix;
    });
  } else {
    pool = flatNodes.filter((n) => n.level === level);
  }
  return Array.from(new Set(pool.map((n) => n.name))).sort((a, b) =>
    a.localeCompare(b, 'ko'),
  );
}

/**
 * 사업 목록 행·헤더가 공유하는 그리드 열 구성.
 * 헤더(CategoryTreeManager)와 행(FlatRow)이 각자 문자열을 갖고 있으면 열을 하나
 * 추가할 때 한쪽만 고쳐 어긋난다 — 정본을 여기 하나로 둔다.
 * 열 구성: [체크박스] 단계별 컬럼... 이름 담당 상태
 */
export function categoryRowGridTemplate(maxLevel: number, selectable: boolean): string {
  const levels = Array.from({ length: maxLevel }, () => '1fr').join(' ');
  return `${selectable ? '32px ' : ''}${levels} 1.2fr 1.2fr 70px`;
}

/**
 * 사업의 담당(개인·팀·강사) ID를 사람이 읽는 라벨로 바꾼다.
 * 셋 다 비어 있으면 미지정 — 이 상태는 "전원 입력 가능"을 뜻하므로 목록에서 드러내야 한다.
 * 이름을 못 찾은 ID는 cuid를 그대로 노출하지 않고 '이름 미확인'으로 둔다.
 */
export function assigneeLabelsOf(
  node: Pick<CategoryNode, 'assignedUserIds' | 'assignedTeamIds' | 'instructorUserIds'>,
  memberNameById: Map<string, string>,
  teamNameById: Map<string, string>,
): { labels: string[]; unassigned: boolean } {
  const users = node.assignedUserIds ?? [];
  const teams = node.assignedTeamIds ?? [];
  const instructors = node.instructorUserIds ?? [];

  return {
    labels: [
      ...users.map((id) => memberNameById.get(id) ?? '이름 미확인'),
      ...teams.map((id) => `${teamNameById.get(id) ?? '이름 미확인'} (팀)`),
      ...instructors.map((id) => `${memberNameById.get(id) ?? '이름 미확인'} (강사)`),
    ],
    unassigned: users.length === 0 && teams.length === 0 && instructors.length === 0,
  };
}

export function findInTree(tree: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of tree) {
    if (n.id === id) return n;
    const found = findInTree(n.children, id);
    if (found) return found;
  }
  return null;
}

// ─── NumberField ───
export function NumberField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
        {label}
      </label>
      <input
        type="number"
        value={value}
        min={0}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />
    </div>
  );
}

// ─── ReadOnlyField ───
export function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">{label}</p>
      <p className="px-2 py-1.5 text-sm text-surface-900 dark:text-surface-100">{value}</p>
    </div>
  );
}

// ─── Modal ───
export function Modal({
  title,
  subtitle,
  children,
  onClose,
  maxWidth = 'max-w-md',
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  onClose: () => void;
  maxWidth?: string;
}) {
  // 이 셸은 마운트되면 곧 열린 상태다 — 호출부가 조건부로 렌더한다.
  // 접근성 동작(Escape·포커스 트랩·포커스 복원·배경 스크롤 잠금)은 useDialog 가 맡는다.
  const { dialogProps, titleId, requestClose } = useDialog({ open: true, onClose });

  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      role="presentation"
      onClick={requestClose}
    >
      <div
        {...dialogProps}
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${maxWidth} p-6 max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="text-lg font-semibold text-surface-900 dark:text-surface-100">{title}</h2>
        {subtitle && (
          <p className="text-xs text-surface-500 mt-1">{subtitle}</p>
        )}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
