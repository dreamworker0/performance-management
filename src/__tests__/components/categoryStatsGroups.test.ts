import { describe, it, expect } from 'vitest';
import { buildGroupedEntries, type SubtotalRow } from '../../components/admin/statistics/shared/categoryStatsGroups';
import type { CategoryStatRow } from '../../lib/api/statistics';

function row(path: string, over: Partial<CategoryStatRow> = {}): CategoryStatRow {
  const name = path.split('/').filter(Boolean).pop() ?? '';
  return {
    categoryId: path,
    name,
    path,
    sessions: 0,
    uniquePaidMale: 0,
    uniquePaidFemale: 0,
    uniqueFreeMale: 0,
    uniqueFreeFemale: 0,
    uniqueUnknown: 0,
    uniqueClientTotal: 0,
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
    totalUnknown: 0,
    partnerCount: 0,
    partnerHead: 0,
    staffSessions: 0,
    staffCount: 0,
    uniqueTotal: 0,
    totalAll: 0,
    target: { count: null, uniquePeople: null, totalPeople: null },
    ...over,
  };
}

describe('buildGroupedEntries — 사업 분류별 실적 소계', () => {
  it('하위 사업이 하나뿐인 분류에도 소계 줄을 넣는다', () => {
    const entries = buildGroupedEntries(
      [
        row('/서비스제공팀/아동식사지원사업/식사지원', { sessions: 6, uniqueFreeFemale: 8 }),
        row('/서비스제공팀/아동식사지원사업/사례관리'),
        row('/서비스제공팀/천천히 함께/멘토링', {
          sessions: 30,
          uniqueFreeMale: 1,
          uniqueClientTotal: 1,
          totalFreeMale: 30,
          target: { count: null, uniquePeople: null, totalPeople: 30 },
        }),
      ],
      true,
    );

    expect(entries.map((e) => (e.type === 'row' ? e.row.name : e.label))).toEqual([
      '식사지원',
      '사례관리',
      '서비스제공팀 > 아동식사지원사업 소계',
      '멘토링',
      '서비스제공팀 > 천천히 함께 소계',
    ]);

    const single = entries[4] as SubtotalRow;
    expect(single.sessions).toBe(30);
    expect(single.uniqueFreeMale).toBe(1);
    expect(single.uniqueClientTotal).toBe(1);
    expect(single.totalFreeMale).toBe(30);
    expect(single.targetTotalPeople).toBe(30);
  });

  it('유료/무료 미지정도 소계에 더하고, 예전 서버 응답(칸 없음)은 0으로 본다', () => {
    const entries = buildGroupedEntries(
      [row('/A팀/사업/하나', { uniqueUnsetMale: 1, totalUnsetMale: 4, totalUnsetFemale: 2 }), row('/A팀/사업/둘')],
      true,
    );
    expect(entries[2]).toMatchObject({ uniqueUnsetMale: 1, uniqueUnsetFemale: 0, totalUnsetMale: 4, totalUnsetFemale: 2 });
  });

  it('묶지 않는 보기에서는 소계 없이 행만 낸다', () => {
    const entries = buildGroupedEntries([row('/A팀/사업/프로그램')], false);
    expect(entries).toEqual([{ type: 'row', row: expect.objectContaining({ name: '프로그램' }) }]);
  });
});
