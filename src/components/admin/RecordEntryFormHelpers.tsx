/* eslint-disable react-refresh/only-export-components */
/**
 * RecordEntryFormHelpers — RecordEntry 폼 공용 프레젠테이션 헬퍼.
 * 사업 목록 자르기(capCategoryList) 때문에 non-component export가 있어 react-refresh를 끈다.
 */

/**
 * 사업 목록에서 한 번에 보여줄 최대 개수.
 * 관리자는 배정과 무관하게 전체 사업을 받으므로(수백 개도 가능) 검색 없이 통째로 그리면
 * 패널이 끝없이 길어진다. 앞쪽만 보여주고 나머지는 검색으로 유도한다.
 */
export const CATEGORY_LIST_LIMIT = 20;

export function capCategoryList<T>(list: T[]): { shown: T[]; hidden: number } {
  return {
    shown: list.slice(0, CATEGORY_LIST_LIMIT),
    hidden: Math.max(0, list.length - CATEGORY_LIST_LIMIT),
  };
}

/** 잘린 개수를 알리고 검색으로 유도한다. 잘린 게 없으면 아무것도 그리지 않는다. */
export function CategoryListMoreHint({ hidden }: { hidden: number }) {
  if (hidden <= 0) return null;
  return (
    <p className="text-xs text-surface-500 text-center py-2">
      {hidden}개가 더 있습니다 — 사업 이름으로 검색해 좁혀 보세요.
    </p>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">
        {title}
      </p>
      {children}
    </div>
  );
}

export function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}
