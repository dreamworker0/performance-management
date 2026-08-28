/**
 * CategoryTreePickers — 담당자·팀·콤보·행 컴포넌트 (책임 단위 분리)
 */
import React, { useMemo, useRef, useState, memo } from 'react';
import type { CategoryNode } from '../../types/category';
import type { ApiUser } from '../../lib/api/users';
import type { MasterItem } from '../../types/master';
import { categoryRowGridTemplate } from './CategoryTreeShared';

// ─── FlatRow ───

/** 담당 표시 — 이름이 길면 앞 2개만 보이고 나머지는 +N (전체는 title로) */
function AssigneeCell({ assignee }: { assignee?: { labels: string[]; unassigned: boolean } }) {
  if (!assignee) return <div />;
  if (assignee.unassigned) {
    return (
      <div>
        <span
          className="text-xs px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
          title="담당을 지정하지 않아 모든 강사가 이 사업에 실적을 입력할 수 있습니다"
        >
          담당 없음
        </span>
      </div>
    );
  }
  const shown = assignee.labels.slice(0, 2).join(', ');
  const rest = assignee.labels.length - 2;
  return (
    <div className="text-xs text-surface-600 dark:text-surface-400 truncate" title={assignee.labels.join(', ')}>
      {shown}
      {rest > 0 && <span className="text-surface-400"> +{rest}</span>}
    </div>
  );
}

interface FlatRowProps {
  node: CategoryNode;
  selectedId: string | null;
  onSelect: (id: string) => void;
  maxLevel: number;
  // 일괄 삭제용 체크박스 (관리자만). 미전달 시 체크박스 열 없음.
  selectable?: boolean;
  checked?: boolean;
  onToggleCheck?: (id: string) => void;
  // 담당(개인·팀·강사) 이름. 미전달 시 담당 열은 비워 둔다.
  assignee?: { labels: string[]; unassigned: boolean };
}

export const FlatRow = memo(function FlatRow({ node, selectedId, onSelect, maxLevel, selectable, checked, onToggleCheck, assignee }: FlatRowProps) {
  const isSelected = selectedId === node.id;
  const parts = node.path.split('/').filter(Boolean);

  return (
    <li>
      <div
        className={`grid gap-2 items-center px-3 py-2.5 cursor-pointer transition-colors ${
          isSelected
            ? 'bg-primary-50 dark:bg-primary-900/20'
            : checked
              ? 'bg-primary-50/40 dark:bg-primary-900/10'
              : 'hover:bg-surface-50 dark:hover:bg-surface-800/40'
        }`}
        style={{ gridTemplateColumns: categoryRowGridTemplate(maxLevel, !!selectable) }}
        onClick={() => onSelect(node.id)}
      >
        {selectable && (
          <div className="flex items-center justify-center" onClick={(e) => e.stopPropagation()}>
            <input
              type="checkbox"
              className="w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 cursor-pointer"
              checked={!!checked}
              onChange={() => onToggleCheck?.(node.id)}
              aria-label={`${node.name} 선택`}
            />
          </div>
        )}
        {Array.from({ length: maxLevel }, (_, i) => {
          const partName = parts[i];
          if (!partName) {
            return (
              <div key={i} className="text-xs text-surface-400 dark:text-surface-600 truncate">-</div>
            );
          }
          return (
            <div key={i} className="text-xs text-surface-600 dark:text-surface-400 truncate">
              {partName}
            </div>
          );
        })}
        <div className={`text-sm font-medium truncate ${isSelected ? 'text-primary-700 dark:text-primary-300' : 'text-surface-900 dark:text-surface-100'}`}>
          {node.name}
        </div>
        <AssigneeCell assignee={assignee} />
        <div className="text-center text-xs">
          <span
            className={`px-1.5 py-0.5 rounded ${
              node.isActive
                ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                : 'bg-surface-200 text-surface-500 dark:bg-surface-700 dark:text-surface-400'
            }`}
          >
            {node.isActive ? '활성' : '비활성'}
          </span>
        </div>
      </div>
    </li>
  );
});

// ─── AssigneePicker ───
export const AssigneePicker = memo(function AssigneePicker({
  users,
  selectedIds,
  onChange,
}: {
  users: ApiUser[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const availableUsers = useMemo(
    () => users.filter((u) => !selectedIds.includes(u.id)),
    [users, selectedIds],
  );

  const suggestions = useMemo(() => {
    const sorted = [...availableUsers].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [availableUsers, query]);

  function addUser(userId: string) {
    onChange([...selectedIds, userId]);
    setQuery('');
    setActiveIndex(0);
    inputRef.current?.focus();
  }

  function removeUser(userId: string) {
    onChange(selectedIds.filter((id) => id !== userId));
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(prev + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const user = suggestions[activeIndex];
      if (user) addUser(user.id);
    } else if (e.key === ',' || e.key === 'Tab') {
      e.preventDefault();
      const user = suggestions[activeIndex];
      if (user) addUser(user.id);
    } else if (e.key === 'Backspace' && !query && selectedIds.length > 0) {
      removeUser(selectedIds[selectedIds.length - 1]!);
    }
  }

  const handleBlur = (e: React.FocusEvent) => {
    if (containerRef.current && !containerRef.current.contains(e.relatedTarget as Node)) {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative" onBlur={handleBlur}>
      <div className="flex flex-wrap gap-1 p-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 min-h-[38px]">
        {selectedIds.map((id) => {
          const u = users.find((usr) => usr.id === id);
          return (
            <span
              key={id}
              className="inline-flex items-center gap-1 bg-primary-100 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300 text-xs font-medium pl-2 pr-1 py-0.5 rounded-full"
            >
              {u?.name ?? id}
              <button
                type="button"
                onClick={() => removeUser(id)}
                aria-label="담당자 제외"
                className="hover:bg-primary-200 dark:hover:bg-primary-800 rounded-full p-0.5"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                </svg>
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActiveIndex(0); }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={selectedIds.length === 0 ? '이름 또는 이메일 검색' : ''}
          className="flex-1 min-w-[80px] bg-transparent text-sm text-surface-900 dark:text-surface-100 outline-hidden px-1"
        />
      </div>

      {open && suggestions.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full max-h-48 overflow-auto bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-lg shadow-lg py-1">
          {suggestions.map((u, idx) => (
            <li
              key={u.id}
              onMouseDown={(e) => { e.preventDefault(); addUser(u.id); }}
              onMouseEnter={() => setActiveIndex(idx)}
              className={`px-3 py-2 cursor-pointer text-sm ${
                idx === activeIndex
                  ? 'bg-primary-50 dark:bg-primary-900/20 text-primary-700 dark:text-primary-300'
                  : 'text-surface-700 dark:text-surface-300 hover:bg-surface-50 dark:hover:bg-surface-800'
              }`}
            >
              <span className="font-medium">{u.name}</span>
              <span className="text-xs text-surface-400 ml-2">{u.email}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});

// ─── TeamPicker ───
export const TeamPicker = memo(function TeamPicker({
  teams,
  selectedIds,
  onChange,
}: {
  teams: MasterItem[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
}) {
  function toggle(teamId: string) {
    if (selectedIds.includes(teamId)) {
      onChange(selectedIds.filter((id) => id !== teamId));
    } else {
      onChange([...selectedIds, teamId]);
    }
  }

  if (teams.length === 0) {
    return (
      <p className="text-xs text-surface-400 py-1">등록된 팀이 없습니다.</p>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {teams.map((team) => {
        const selected = selectedIds.includes(team.id);
        return (
          <button
            key={team.id}
            type="button"
            onClick={() => toggle(team.id)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
              selected
                ? 'bg-accent-100 dark:bg-accent-900/30 text-accent-700 dark:text-accent-300 border-accent-300 dark:border-accent-700'
                : 'bg-surface-100 dark:bg-surface-800 text-surface-600 dark:text-surface-400 border-surface-300 dark:border-surface-600 hover:border-accent-400 hover:text-accent-600'
            }`}
          >
            {selected && (
              <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
              </svg>
            )}
            {team.name}
          </button>
        );
      })}
    </div>
  );
});

// ─── ComboInput ───
export const ComboInput = memo(function ComboInput({
  value,
  onChange,
  options,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [mode, setMode] = useState<'select' | 'input'>(() => {
    if (options.length === 0) return 'input';
    if (value && !options.includes(value)) return 'input';
    return 'select';
  });

  if (mode === 'input' || options.length === 0) {
    return (
      <div className="flex gap-1">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          maxLength={100}
          autoFocus={autoFocus}
          className="flex-1 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
        {options.length > 0 && (
          <button
            type="button"
            onClick={() => { onChange(''); setMode('select'); }}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600 shrink-0"
            title="기존 목록에서 선택"
          >
            목록
          </button>
        )}
      </div>
    );
  }

  return (
    <select
      value={options.includes(value) ? value : ''}
      onChange={(e) => {
        if (e.target.value === '__new__') {
          onChange('');
          setMode('input');
        } else {
          onChange(e.target.value);
        }
      }}
      autoFocus={autoFocus}
      className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
    >
      <option value="">{placeholder ?? '선택'}</option>
      {options.map((o) => (
        <option key={o} value={o}>{o}</option>
      ))}
      <option value="__new__">+ 직접 입력</option>
    </select>
  );
});
