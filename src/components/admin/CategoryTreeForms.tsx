/**
 * CategoryTreeForms — 사업(카테고리) 생성 폼 (책임 단위 분리)
 */
import React, { useState } from 'react';
import type { CategoryNode } from '../../types/category';
import {
  sanitizeName,
  suggestionsForLevel,
  LEVEL_CHIP_STYLE,
  NumberField,
  type FullCreatePayload,
} from './CategoryTreeShared';
import { ComboInput } from './CategoryTreePickers';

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
