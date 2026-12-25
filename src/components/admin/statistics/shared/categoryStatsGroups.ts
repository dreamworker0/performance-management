import type { CategoryStatRow } from '../../../../lib/api/statistics';
import { sumUnset, type UnsetFigures } from '../../../../lib/paidUnset';

// 사업 분류별 실적 표의 행을 상위 분류로 묶고 소계 줄을 끼운다. 화면·엑셀·결재용 출력이 모두 이 결과를 쓴다.

/** path에서 상위 분류 그룹 키를 추출 (마지막 세그먼트 제외) */
function groupKey(path: string): string {
  const parts = path.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1).join(' > ') : '기타';
}

export interface GroupedRow {
  type: 'row';
  row: CategoryStatRow;
}
export interface SubtotalRow extends UnsetFigures {
  type: 'subtotal';
  label: string;
  sessions: number;
  uniquePaidMale: number;
  uniquePaidFemale: number;
  uniqueFreeMale: number;
  uniqueFreeFemale: number;
  uniqueClientTotal: number;
  totalPaidMale: number;
  totalPaidFemale: number;
  totalFreeMale: number;
  totalFreeFemale: number;
  totalUnknown: number;
  partnerCount: number;
  partnerHead: number;
  staffSessions: number;
  staffCount: number;
  targetTotalPeople: number | null;
}
export type TableEntry = GroupedRow | SubtotalRow;

export function buildGroupedEntries(rows: CategoryStatRow[], showGroups: boolean): TableEntry[] {
  if (!showGroups) return rows.map((r) => ({ type: 'row' as const, row: r }));

  const groups = new Map<string, CategoryStatRow[]>();
  for (const r of rows) {
    const key = groupKey(r.path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }

  const entries: TableEntry[] = [];
  for (const [label, items] of groups) {
    for (const r of items) entries.push({ type: 'row', row: r });
    // 소계 — 하위 행이 하나뿐이어도 넣는다. 소계 줄만 따라 읽거나 옮겨 적을 때 그 사업이 빠지지 않게.
    entries.push({
      type: 'subtotal',
      label: `${label} 소계`,
      sessions: items.reduce((s, r) => s + r.sessions, 0),
      uniquePaidMale: items.reduce((s, r) => s + r.uniquePaidMale, 0),
      uniquePaidFemale: items.reduce((s, r) => s + r.uniquePaidFemale, 0),
      uniqueFreeMale: items.reduce((s, r) => s + r.uniqueFreeMale, 0),
      uniqueFreeFemale: items.reduce((s, r) => s + r.uniqueFreeFemale, 0),
      uniqueClientTotal: items.reduce((s, r) => s + r.uniqueClientTotal, 0),
      totalPaidMale: items.reduce((s, r) => s + r.totalPaidMale, 0),
      totalPaidFemale: items.reduce((s, r) => s + r.totalPaidFemale, 0),
      totalFreeMale: items.reduce((s, r) => s + r.totalFreeMale, 0),
      totalFreeFemale: items.reduce((s, r) => s + r.totalFreeFemale, 0),
      ...sumUnset(items),
      totalUnknown: items.reduce((s, r) => s + r.totalUnknown, 0),
      partnerCount: items.reduce((s, r) => s + r.partnerCount, 0),
      partnerHead: items.reduce((s, r) => s + r.partnerHead, 0),
      staffSessions: items.reduce((s, r) => s + r.staffSessions, 0),
      staffCount: items.reduce((s, r) => s + r.staffCount, 0),
      targetTotalPeople: items.some((r) => r.target.totalPeople !== null)
        ? items.reduce((s, r) => s + (r.target.totalPeople ?? 0), 0)
        : null,
    });
  }
  return entries;
}
