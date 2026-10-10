/**
 * 단체유형 고르기 — 여러 개를 고른다.
 *
 * 한 단체가 상가인사 캠페인 대상이면서 후원처·자원봉사단체이기도 하다(2026-10-10 현장 요청).
 * 드롭다운 하나로는 하나만 고를 수 있어 같은 단체를 유형마다 따로 등록해야 했다.
 * 유형 수가 많지 않아(기관당 수 개~십수 개) 한눈에 보이는 칩으로 둔다.
 *
 * 고른 순서가 아니라 마스터 목록 순서로 돌려준다 — 화면을 다시 열어도 같은 순서로 보이게.
 */
import type { PartnerTypeRef } from '../../types/partner';

export function PartnerTypePicker({
  types,
  value,
  onChange,
  label = '단체유형',
}: {
  types: PartnerTypeRef[];
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
}) {
  const picked = new Set(value);

  function toggle(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(types.filter((t) => next.has(t.id)).map((t) => t.id));
  }

  if (types.length === 0) {
    return <p className="text-xs text-surface-500">등록된 단체유형이 없습니다.</p>;
  }

  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {types.map((t) => {
        const on = picked.has(t.id);
        return (
          <label
            key={t.id}
            className={`inline-flex items-center gap-1.5 min-h-12 px-3 rounded-full border text-sm cursor-pointer select-none transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary-500 ${
              on
                ? 'border-primary-500 bg-primary-50 text-primary-700 dark:border-primary-400 dark:bg-primary-900/30 dark:text-primary-200'
                : 'border-surface-300 bg-white text-surface-700 hover:bg-surface-50 dark:border-surface-600 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700'
            }`}
          >
            <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(t.id)} />
            <span aria-hidden="true" className={on ? '' : 'invisible'}>✓</span>
            {t.name}
          </label>
        );
      })}
    </div>
  );
}
