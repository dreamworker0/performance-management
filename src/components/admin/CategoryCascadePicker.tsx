import { useEffect, useMemo } from 'react';
import SearchableSelect from '../common/SearchableSelect';
import type { CategoryNode } from '../../types/category';
import type { OrgMember } from '../../lib/api/users';
import type { MasterItem } from '../../types/master';
import {
  matchesOwner,
  parentPathOf,
  UNASSIGNED_OWNER,
  type OwnerFilter,
} from './categoryCascadeFilter';

interface Props {
  categories: CategoryNode[];
  members: OrgMember[];
  teams: MasterItem[];
  owner: OwnerFilter;
  onOwnerChange: (v: OwnerFilter) => void;
  parentPath: string;
  onParentPathChange: (v: string) => void;
  categoryId: string;
  onCategoryChange: (v: string) => void;
  disabled?: boolean;
  /**
   * 가운데 "사업" 단계를 보일지. 기본은 보인다.
   *
   * 출석부 관리에서는 뺐다 — 세부 프로그램 칸이 이름으로 바로 검색되므로 중간 단계가
   * 한 번 더 고르게 만드는 일만 했다. 숨기면 상위 사업 필터가 걸리지 않아
   * 세부 프로그램 목록에 전부 나온다.
   */
  showParent?: boolean;
}

/**
 * 담당 → 상위 사업 → 세부 프로그램 순으로 좁혀 고르는 선택기.
 *
 * 출석부 관리에서는 팀 담당으로 지정된 사업까지 모두 한 목록에 나열돼, 세부 프로그램이
 * 수백 개인 기관에서는 내 사업을 찾는 것 자체가 일이었다. 확인용으로 전체를 볼 수 있어야
 * 하므로 목록을 줄이는 대신, 담당과 상위 사업으로 단계를 좁혀 고르게 한다.
 */
export default function CategoryCascadePicker({
  categories,
  members,
  teams,
  owner,
  onOwnerChange,
  parentPath,
  onParentPathChange,
  categoryId,
  onCategoryChange,
  disabled,
  showParent = true,
}: Props) {
  const memberNameById = useMemo(
    () => new Map(members.map((m) => [m.id, m.name])),
    [members],
  );

  // 담당 선택지 — 실제로 사업을 맡고 있는 사람·팀만 올린다(빈 선택지를 만들지 않는다).
  const ownerOptions = useMemo(() => {
    const userIds = new Set<string>();
    const teamIds = new Set<string>();
    let hasUnassigned = false;
    for (const c of categories) {
      c.assignedUserIds.forEach((id) => userIds.add(id));
      c.instructorUserIds.forEach((id) => userIds.add(id));
      c.assignedTeamIds.forEach((id) => teamIds.add(id));
      if (
        c.assignedUserIds.length === 0 &&
        c.assignedTeamIds.length === 0 &&
        c.instructorUserIds.length === 0
      ) {
        hasUnassigned = true;
      }
    }

    const users = [...userIds]
      .map((id) => ({
        id: `user:${id}`,
        label: memberNameById.get(id) ?? '(퇴사·알 수 없음)',
        sublabel: '직원',
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ko'));

    const teamOpts = [...teamIds]
      .map((id) => ({
        id: `team:${id}`,
        label: teams.find((t) => t.id === id)?.name ?? '(알 수 없는 팀)',
        sublabel: '팀',
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ko'));

    return [
      ...users,
      ...teamOpts,
      ...(hasUnassigned ? [{ id: UNASSIGNED_OWNER, label: '담당 없음', sublabel: '담당자가 없는 사업' }] : []),
    ];
  }, [categories, memberNameById, teams]);

  const byOwner = useMemo(
    () => categories.filter((c) => matchesOwner(c, owner)),
    [categories, owner],
  );

  const parentOptions = useMemo(() => {
    const paths = new Set<string>();
    byOwner.forEach((c) => {
      const p = parentPathOf(c);
      if (p) paths.add(p);
    });
    return [...paths]
      .sort((a, b) => a.localeCompare(b, 'ko'))
      .map((p) => ({ id: p, label: p }));
  }, [byOwner]);

  const leafOptions = useMemo(
    () =>
      byOwner
        .filter((c) => !parentPath || parentPathOf(c) === parentPath)
        .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
        .map((c) => ({ id: c.id, label: c.name, sublabel: parentPathOf(c) || undefined })),
    [byOwner, parentPath],
  );

  // 위 단계를 바꾸면 아래 선택이 목록 밖으로 나갈 수 있다.
  // 남길 수 있으면 남기고, 안 되면 후보가 하나뿐일 때만 자동으로 골라 준다.
  useEffect(() => {
    // 단계를 숨기면 고를 수단이 없으므로 걸려 있던 필터도 푼다.
    if (!showParent) {
      if (parentPath) onParentPathChange('');
      return;
    }
    if (parentPath && !parentOptions.some((o) => o.id === parentPath)) {
      onParentPathChange('');
    }
  }, [parentOptions, parentPath, onParentPathChange, showParent]);

  useEffect(() => {
    if (categoryId && leafOptions.some((o) => o.id === categoryId)) return;
    onCategoryChange(leafOptions.length === 1 ? leafOptions[0]!.id : '');
  }, [leafOptions, categoryId, onCategoryChange]);

  return (
    <div className={`grid grid-cols-1 gap-2 w-full ${showParent ? 'sm:grid-cols-3 max-w-3xl' : 'sm:grid-cols-2 max-w-2xl'}`}>
      <div>
        <p className="text-xs text-surface-500 mb-1">담당</p>
        <SearchableSelect
          value={owner}
          onChange={onOwnerChange}
          options={ownerOptions}
          emptyOptionLabel="전체 담당"
          placeholder="직원·팀 이름으로 검색"
          disabled={disabled}
          aria-label="담당 선택"
        />
      </div>
      {showParent && (
        <div>
          <p className="text-xs text-surface-500 mb-1">사업</p>
          <SearchableSelect
            value={parentPath}
            onChange={onParentPathChange}
            options={parentOptions}
            emptyOptionLabel="전체 사업"
            placeholder="사업명으로 검색"
            disabled={disabled || parentOptions.length === 0}
            aria-label="상위 사업 선택"
          />
        </div>
      )}
      <div>
        <p className="text-xs text-surface-500 mb-1">
          세부 프로그램
          <span className="ml-1 text-surface-400">{leafOptions.length}개</span>
        </p>
        <SearchableSelect
          value={categoryId}
          onChange={onCategoryChange}
          options={leafOptions}
          placeholder={leafOptions.length === 0 ? '해당하는 사업이 없습니다' : '세부 프로그램 검색'}
          disabled={disabled || leafOptions.length === 0}
          aria-label="세부 프로그램 선택"
        />
      </div>
    </div>
  );
}
