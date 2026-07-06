/* eslint-disable react-refresh/only-export-components */
/**
 * CategoryTreeHelpers — CategoryTreeManager에서 사용하는 서브 컴포넌트 모음
 * 거대 컴포넌트 분리를 위해 추출됨 (NodeEditor 제외 — 자체 상태가 복잡해서 메인 파일에 유지)
 */

import React, { useMemo, useRef, useState, memo } from 'react';
import toast from 'react-hot-toast';
import type { CategoryNode, CategoryTreeItem } from '../../types/category';
import type { ApiUser } from '../../lib/api/users';
import type { MasterItem } from '../../types/master';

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

export function findInTree(tree: CategoryTreeItem[], id: string): CategoryTreeItem | null {
  for (const n of tree) {
    if (n.id === id) return n;
    const found = findInTree(n.children, id);
    if (found) return found;
  }
  return null;
}

// ─── FlatRow ───
interface FlatRowProps {
  node: CategoryNode;
  selectedId: string | null;
  onSelect: (id: string) => void;
  maxLevel: number;
  // 일괄 삭제용 체크박스 (관리자만). 미전달 시 체크박스 열 없음.
  selectable?: boolean;
  checked?: boolean;
  onToggleCheck?: (id: string) => void;
}

export const FlatRow = memo(function FlatRow({ node, selectedId, onSelect, maxLevel, selectable, checked, onToggleCheck }: FlatRowProps) {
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
        style={{
          gridTemplateColumns: `${selectable ? '32px ' : ''}${Array.from({ length: maxLevel }, () => '1fr').join(' ')} 1.2fr 70px`,
        }}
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
  return (
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className={`bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full ${maxWidth} p-6 max-h-[90vh] overflow-y-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-lg font-semibold text-surface-900 dark:text-surface-100">{title}</h2>
        {subtitle && (
          <p className="text-xs text-surface-500 mt-1">{subtitle}</p>
        )}
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

// ─── FullCreateForm ───
export function FullCreateForm({
  levelLabels,
  flatNodes,
  onSubmit,
  onCancel,
  submitting,
}: {
  levelLabels: string[];
  flatNodes: CategoryNode[];
  onSubmit: (payload: FullCreatePayload) => void;
  onCancel: () => void;
  submitting: boolean;
}) {
  const maxLevel = levelLabels.length;
  const [names, setNames] = useState<string[]>(() => Array.from({ length: maxLevel }, () => ''));
  const [isActive, setIsActive] = useState(true);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [targetCount, setTargetCount] = useState('');
  const [targetUniquePeople, setTargetUniquePeople] = useState('');
  const [targetTotalPeople, setTargetTotalPeople] = useState('');

  const deepestLevel = (() => {
    for (let i = maxLevel - 1; i >= 0; i--) {
      if ((names[i] ?? '').trim()) return i + 1;
    }
    return 0;
  })();

  function updateName(idx: number, value: string) {
    setNames((prev) => prev.map((v, i) => (i === idx ? value : v)));
  }

  function labelOf(level: number): string {
    return levelLabels[level - 1] ?? `${level}단계`;
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({
          names,
          meta: { isActive, isPaid, targetCount, targetUniquePeople, targetTotalPeople },
        });
      }}
      className="space-y-5"
    >
      <section>
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">기본 정보</p>
        <div className="space-y-3">
          {Array.from({ length: maxLevel }, (_, i) => i + 1).map((level) => {
            const idx = level - 1;
            const required = level === 1;
            const isDeepest = level === deepestLevel;
            const options = suggestionsForLevel(flatNodes, names, level);
            return (
              <div key={level}>
                <label className="flex items-center gap-2 text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
                  <span className={`px-1.5 py-0.5 rounded font-medium ${LEVEL_CHIP_STYLE[level] ?? 'bg-surface-200 text-surface-700'}`}>
                    {labelOf(level)}
                  </span>
                  {required && <span className="text-rose-500">*</span>}
                  {isDeepest && !required && (
                    <span className="text-[10px] text-primary-600 dark:text-primary-400 font-semibold">사업 단위(leaf)</span>
                  )}
                </label>
                <ComboInput
                  value={names[idx] ?? ''}
                  onChange={(v) => updateName(idx, sanitizeName(v))}
                  options={options}
                  placeholder={required ? '예) 교육사업' : '선택'}
                  autoFocus={level === 1}
                />
              </div>
            );
          })}

          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span className="text-surface-700 dark:text-surface-300">활성 상태</span>
            <span className="text-xs text-surface-500">— 비활성 시 실적 입력 시 노출에서 제외</span>
          </label>

          <p className="text-xs text-surface-500">
            비워둔 단계는 생성되지 않습니다. 위에서부터 순서대로 입력해주세요.
          </p>
        </div>
      </section>

      <section className="pt-1 border-t border-surface-200 dark:border-surface-700">
        <div className="flex items-center justify-between mb-2 mt-3">
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">사업 메타</p>
          <span className="text-xs text-surface-500">
            {deepestLevel ? `${labelOf(deepestLevel)}에 적용` : 'leaf 전용'}
          </span>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">유료/무료</label>
            <select
              value={isPaid}
              onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
              className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            >
              <option value="null">무관</option>
              <option value="false">무료</option>
              <option value="true">유료</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <NumberField label="목표 회수" value={targetCount} onChange={setTargetCount} />
            <NumberField label="목표 실인원" value={targetUniquePeople} onChange={setTargetUniquePeople} />
            <NumberField label="목표 연인원" value={targetTotalPeople} onChange={setTargetTotalPeople} />
          </div>
        </div>
      </section>

      <button
        type="submit"
        disabled={submitting}
        className="w-full px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
      >
        {submitting ? '등록 중...' : '등록'}
      </button>

      <div className="pt-2 border-t border-surface-200 dark:border-surface-700">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="w-full px-3 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded disabled:opacity-50"
        >
          취소
        </button>
      </div>
    </form>
  );
}

// ─── CreateForm ───
export function CreateForm({
  label,
  value,
  onChange,
  onSubmit,
  onCancel,
  submitting,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  submitting: boolean;
}) {
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-4">
      <div>
        <label className="block text-xs font-medium text-surface-600 dark:text-surface-400 mb-1">
          {label} *
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(sanitizeName(e.target.value))}
          autoFocus
          maxLength={100}
          className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </div>
      <div className="flex gap-2 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="px-4 py-2 bg-surface-200 hover:bg-surface-300 dark:bg-surface-700 dark:hover:bg-surface-600 disabled:opacity-50 text-sm font-medium rounded"
        >
          취소
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-medium rounded"
        >
          {submitting ? '등록 중...' : '등록'}
        </button>
      </div>
    </form>
  );
}
