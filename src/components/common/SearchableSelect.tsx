import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface SearchableOption {
  id: string;
  label: string;
  /** 라벨만으로 구분이 안 될 때 아래에 작게 붙이는 설명 (예: 사업 경로) */
  sublabel?: string;
}

interface Props {
  value: string;
  onChange: (value: string) => void;
  options: SearchableOption[];
  /** 값이 비었을 때 보여줄 항목 라벨. 지정하면 "전체" 선택지가 목록 맨 위에 생긴다. */
  emptyOptionLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  /** 목록이 이 개수보다 많을 때만 검색칸을 띄운다. 기본 8. */
  searchThreshold?: number;
  /**
   * 트리거(닫혀 있을 때 보이는 상자)의 모양을 통째로 바꾼다 — 여백·테두리·둥글기·글자색.
   * 주면 아래 기본 모양을 **대체**한다. 옆에 놓인 `<select>`와 높이를 맞춰야 할 때 쓴다.
   *
   * 바깥 래퍼가 아니라 트리거에 붙이는 이유: 래퍼에 붙이면 래퍼가 그린 상자 안에
   * 트리거가 자기 상자를 또 그려 두 겹이 되고, 그만큼 옆 칸보다 높아진다.
   * (2026-09-12 현장 제보 "행정동 전체의 상자 높이가 다른 항목과 다르다")
   */
  className?: string;
  'aria-label'?: string;
}

/** 트리거의 뼈대 — 모양(className)을 바꿔도 이건 남는다. */
const TRIGGER_LAYOUT =
  'w-full flex items-center justify-between gap-2 text-left disabled:opacity-50 disabled:cursor-not-allowed';

/** className을 주지 않았을 때의 기본 모양. */
const TRIGGER_SKIN =
  'px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';

/**
 * 검색 가능한 선택 상자.
 *
 * 사업이 300개를 넘어가면 기본 <select>로는 스크롤만 하다 끝난다. 열면 바로 검색칸에
 * 포커스가 가고, 타이핑으로 좁힌 뒤 위/아래·Enter로 고를 수 있게 한다.
 */
export default function SearchableSelect({
  value,
  onChange,
  options,
  emptyOptionLabel,
  placeholder = '검색',
  disabled,
  searchThreshold = 8,
  className = '',
  'aria-label': ariaLabel,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const listboxId = useId();

  // "전체" 항목은 빈 값(id: '')으로 목록 맨 위에 넣어 나머지와 같은 방식으로 다룬다.
  const allOptions = useMemo<SearchableOption[]>(
    () => (emptyOptionLabel ? [{ id: '', label: emptyOptionLabel }, ...options] : options),
    [emptyOptionLabel, options],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter(
      (o) =>
        o.label.toLowerCase().includes(q) || (o.sublabel ?? '').toLowerCase().includes(q),
    );
  }, [allOptions, query]);

  const selected = allOptions.find((o) => o.id === value);
  const showSearch = allOptions.length > searchThreshold;

  // 바깥 클릭·ESC로 닫기
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, [open]);

  // 열릴 때마다 검색어를 비우고 현재 값에 커서를 둔다.
  useEffect(() => {
    if (!open) return;
    setQuery('');
    const idx = filtered.findIndex((o) => o.id === value);
    setActiveIndex(idx >= 0 ? idx : 0);
    if (showSearch) requestAnimationFrame(() => inputRef.current?.focus());
    // filtered는 열린 직후 한 번만 참고하면 된다 — 타이핑마다 커서를 되돌리면 안 된다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 검색어가 바뀌면 첫 항목으로 커서를 옮긴다.
  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  // 키보드로 이동한 항목이 화면 밖이면 따라 스크롤한다.
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[activeIndex] as HTMLElement | undefined;
    // jsdom·구형 브라우저에는 없는 API — 없으면 스크롤 보정만 건너뛴다.
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, open]);

  function commit(id: string) {
    onChange(id);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = filtered[activeIndex];
      if (hit) commit(hit.id);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`${TRIGGER_LAYOUT} ${className || TRIGGER_SKIN}`}
      >
        <span className={`truncate ${selected ? '' : 'text-surface-400'}`}>
          {selected?.label ?? placeholder}
        </span>
        <svg className="w-4 h-4 shrink-0 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[240px] bg-white dark:bg-surface-800 border border-surface-200 dark:border-surface-600 rounded-lg shadow-lg overflow-hidden">
          {showSearch && (
            <div className="p-2 border-b border-surface-100 dark:border-surface-700">
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                aria-controls={listboxId}
                className="w-full px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-900 text-sm text-surface-900 dark:text-surface-100"
              />
            </div>
          )}
          <ul
            ref={listRef}
            id={listboxId}
            role="listbox"
            className="max-h-64 overflow-y-auto py-1"
          >
            {filtered.length === 0 ? (
              <li className="px-3 py-4 text-center text-sm text-surface-500">
                검색 결과가 없습니다.
              </li>
            ) : (
              filtered.map((o, i) => {
                const isActive = i === activeIndex;
                const isSelected = o.id === value;
                return (
                  <li
                    key={o.id || '__all__'}
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActiveIndex(i)}
                    onClick={() => commit(o.id)}
                    className={`px-3 py-2 cursor-pointer text-sm ${
                      isActive
                        ? 'bg-primary-50 dark:bg-primary-950/40'
                        : ''
                    } ${
                      isSelected
                        ? 'text-primary-700 dark:text-primary-300 font-medium'
                        : 'text-surface-900 dark:text-surface-100'
                    }`}
                  >
                    <div className="truncate">{o.label}</div>
                    {o.sublabel && (
                      <div className="text-xs text-surface-500 truncate">{o.sublabel}</div>
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
