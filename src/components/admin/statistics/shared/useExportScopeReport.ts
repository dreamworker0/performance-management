import { useEffect } from 'react';
import type { CategoryTreeItem } from '../../../../types/category';
import { describeCategoryIds } from './categoryTreeUtils';

export type ExportScope = { categoryIds: string[]; label: string };

/**
 * 탭에서 고른 사업을 통계 화면 위쪽의 "실적 엑셀 내보내기"에 알린다.
 *
 * 부서를 체크하고 내보내도 기관 전체가 나왔다 — 고른 것이 탭 안에만 있어 위쪽이 몰랐다.
 * 탭을 떠나면(언마운트) 비운다. 다른 탭의 내보내기가 이 탭의 선택으로 좁혀지면 안 된다.
 */
export function useExportScopeReport(
  tree: CategoryTreeItem[],
  categoryIds: string[] | undefined,
  onChange?: (scope: ExportScope | null) => void,
) {
  const key = categoryIds?.join(',') ?? '';
  useEffect(() => {
    if (!onChange) return;
    const ids = key ? key.split(',') : [];
    onChange(ids.length > 0 ? { categoryIds: ids, label: describeCategoryIds(tree, ids) } : null);
  }, [tree, key, onChange]);
  useEffect(() => () => onChange?.(null), [onChange]);
}
