/**
 * 실인원 그룹 집계 — 2026-09-06 현장 제보 재현.
 *
 * 장안종합사회복지관: 통계 › 사업 분류별 실적 › **소분류별** 에서 '신호등' 사업의
 * `공동체 활동` 실인원이 42(무료남 29 + 무료여 13)로 나왔다. 실제는 최대 20명 정도다.
 *
 * 원인: 리프(세부 프로그램) 단위 실인원은 Set 이라 정확한데, 소분류처럼 리프보다 위
 * 단계로 접을 때 프론트엔드가 그 값을 **합산**했다. 실인원은 더할 수 있는 수가 아니다 —
 * 한 사람이 같은 소분류 아래 두 프로그램에 나오면 2명으로 세진다.
 *
 * 정답은 합이 아니라 **합집합의 크기**이고, 합집합은 "어느 프로그램에 누가 나왔는지"를
 * 아는 서버만 만들 수 있다. 그래서 서버가 단계별 그룹 행을 함께 내려준다.
 */
import { describe, it, expect } from 'vitest';
import { buildCategoryGroupRows, type CategoryLeafRowInput } from '../services/statisticsGrouping.js';

/** 리프 하나에 참여자(성별·유무료)를 넣어 입력 행을 만든다. */
function leaf(
  path: string,
  people: { id: string; gender: 'male' | 'female' | null; paid?: boolean }[],
  extra: Partial<CategoryLeafRowInput> = {},
): CategoryLeafRowInput {
  const row: CategoryLeafRowInput = {
    categoryId: path,
    name: path.split('/').pop()!,
    path,
    sessions: 1,
    clientIdsPaidMale: new Set(),
    clientIdsPaidFemale: new Set(),
    clientIdsFreeMale: new Set(),
    clientIdsFreeFemale: new Set(),
    clientIdsUnsetMale: new Set(),
    clientIdsUnsetFemale: new Set(),
    clientIdsUnknown: new Set(),
    clientIdsAll: new Set(),
    partnerIds: new Set(),
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 0,
    totalFreeFemale: 0,
    totalUnsetMale: 0,
    totalUnsetFemale: 0,
    totalUnknown: 0,
    totalPartnerHead: 0,
    staffSessions: 0,
    staffCount: 0,
    target: { count: null, uniquePeople: null, totalPeople: null },
    ...extra,
  };
  for (const p of people) {
    row.clientIdsAll.add(p.id);
    const paid = p.paid === true;
    if (paid && p.gender === 'male') { row.clientIdsPaidMale.add(p.id); row.totalPaidMale += 1; }
    else if (paid && p.gender === 'female') { row.clientIdsPaidFemale.add(p.id); row.totalPaidFemale += 1; }
    else if (!paid && p.gender === 'male') { row.clientIdsFreeMale.add(p.id); row.totalFreeMale += 1; }
    else if (!paid && p.gender === 'female') { row.clientIdsFreeFemale.add(p.id); row.totalFreeFemale += 1; }
    else { row.clientIdsUnknown.add(p.id); row.totalUnknown += 1; }
  }
  return row;
}

describe('실인원은 합이 아니라 합집합이다 (현장 제보 재현)', () => {
  // 소분류 `공동체 활동` 아래 프로그램 둘. 같은 사람들이 양쪽에 나온다.
  const rows = [
    leaf('답십리전농동팀/신호등/공동체 활동/텃밭', [
      { id: 'c1', gender: 'male' },
      { id: 'c2', gender: 'male' },
      { id: 'c3', gender: 'female' },
    ]),
    leaf('답십리전농동팀/신호등/공동체 활동/나들이', [
      { id: 'c1', gender: 'male' },   // 텃밭에도 나온 같은 사람
      { id: 'c2', gender: 'male' },   // 〃
      { id: 'c4', gender: 'female' },
    ]),
  ];

  it('소분류로 접으면 겹치는 사람을 한 번만 센다', () => {
    // depth 3 = 답십리전농동팀 > 신호등 > 공동체 활동
    const groups = buildCategoryGroupRows(rows, 3);
    expect(groups).toHaveLength(1);
    const g = groups[0]!;

    // 실인원: c1·c2·c3·c4 = 4명. 리프 합산이면 3+3=6이 된다(제보된 증상).
    expect(g.uniqueClientTotal).toBe(4);
    expect(g.uniqueFreeMale).toBe(2);    // c1·c2 — 합산이면 4
    expect(g.uniqueFreeFemale).toBe(2);  // c3·c4
    expect(g.uniqueTotal).toBe(4);
  });

  it('연인원과 회수는 그대로 합산한다 — 참여 건수는 더하는 것이 맞다', () => {
    const g = buildCategoryGroupRows(rows, 3)[0]!;
    expect(g.totalFreeMale).toBe(4);   // 2 + 2
    expect(g.totalFreeFemale).toBe(2); // 1 + 1
    expect(g.totalAll).toBe(6);
    expect(g.sessions).toBe(2);        // 프로그램마다 별개의 진행
  });

  it('더 위 단계로 접어도 합집합이 유지된다', () => {
    // depth 2 = 답십리전농동팀 > 신호등
    const g = buildCategoryGroupRows(rows, 2)[0]!;
    expect(g.uniqueClientTotal).toBe(4);
  });

  it('겹치는 사람이 없으면 합집합과 합이 같다 — 회귀 확인용', () => {
    const disjoint = [
      leaf('팀/사업/소분류/A', [{ id: 'a1', gender: 'male' }, { id: 'a2', gender: 'female' }]),
      leaf('팀/사업/소분류/B', [{ id: 'b1', gender: 'male' }]),
    ];
    const g = buildCategoryGroupRows(disjoint, 3)[0]!;
    expect(g.uniqueClientTotal).toBe(3);
    expect(g.uniqueFreeMale).toBe(2);
  });

  it('한 사람이 유료와 무료 양쪽에 나오면 각 칸에서 한 번씩, 계에서는 한 번만 센다', () => {
    // 칸별 실인원의 합이 계와 다를 수 있다 — 계는 사람 수라 중복을 걷어낸다.
    const both = [
      leaf('팀/사업/소분류/A', [{ id: 'x', gender: 'male', paid: true }]),
      leaf('팀/사업/소분류/B', [{ id: 'x', gender: 'male', paid: false }]),
    ];
    const g = buildCategoryGroupRows(both, 3)[0]!;
    expect(g.uniquePaidMale).toBe(1);
    expect(g.uniqueFreeMale).toBe(1);
    expect(g.uniqueClientTotal).toBe(1);
  });

  it('단체(PARTNER)의 실단체 수도 합집합으로 센다', () => {
    const withPartners = [
      leaf('팀/사업/소분류/A', [], { partnerIds: new Set(['p1', 'p2']), totalPartnerHead: 10 }),
      leaf('팀/사업/소분류/B', [], { partnerIds: new Set(['p2', 'p3']), totalPartnerHead: 5 }),
    ];
    const g = buildCategoryGroupRows(withPartners, 3)[0]!;
    expect(g.partnerCount).toBe(3);      // p1·p2·p3 — 합산이면 4
    expect(g.partnerHead).toBe(15);      // 연인원이라 합산이 맞다
    expect(g.uniqueTotal).toBe(3);
  });

  it('서로 다른 소분류는 따로 묶인다', () => {
    const two = [
      leaf('팀/사업/소분류A/1', [{ id: 'c1', gender: 'male' }]),
      leaf('팀/사업/소분류B/1', [{ id: 'c1', gender: 'male' }]),
    ];
    const groups = buildCategoryGroupRows(two, 3);
    expect(groups).toHaveLength(2);
    // 같은 사람이 두 소분류에 나오면 각 소분류에서 1명씩이 맞다.
    expect(groups.every((g) => g.uniqueClientTotal === 1)).toBe(true);
  });

  it('목표치는 합산한다 — 프로그램별로 세운 목표의 합이 상위 목표다', () => {
    const withTargets = [
      leaf('팀/사업/소분류/A', [], { target: { count: 10, uniquePeople: 5, totalPeople: 20 } }),
      leaf('팀/사업/소분류/B', [], { target: { count: 4, uniquePeople: null, totalPeople: 8 } }),
    ];
    const g = buildCategoryGroupRows(withTargets, 3)[0]!;
    expect(g.target.count).toBe(14);
    expect(g.target.totalPeople).toBe(28);
    // 하나라도 값이 있으면 그 합, 전부 없으면 null(미설정)로 남긴다 — 기존 동작 유지.
    expect(g.target.uniquePeople).toBe(5);
  });
});

// 나이대별 화면의 "기관별" — 사업을 나누지 않고 기관 전체를 한 줄로 본다.
describe('depth 0 — 기관 전체를 한 줄로 접는다', () => {
  it('서로 다른 사업이라도 한 행으로 모이고, 실인원은 합집합이다', () => {
    const rows = buildCategoryGroupRows(
      [
        leaf('/함께걷기과/무료급식/배달급식', [{ id: 'p1', gender: 'female' }, { id: 'p2', gender: 'male' }]),
        leaf('/곁에있기과/동네안녕/상가인사', [{ id: 'p1', gender: 'female' }, { id: 'p3', gender: 'male' }]),
      ],
      0,
    );

    expect(rows).toHaveLength(1);
    expect(rows[0]!.name).toBe('기관 전체');
    // p1 이 두 사업에 겹친다 — 합이면 4, 합집합이면 3.
    expect(rows[0]!.uniqueClientTotal).toBe(3);
    expect(rows[0]!.totalAll).toBe(4);
  });
});

describe('유료/무료 미지정', () => {
  it('실인원은 합집합, 연인원은 합으로 접고 계에 넣는다', () => {
    const unset = { clientIdsAll: new Set(['a']), clientIdsUnsetMale: new Set(['a']), totalUnsetMale: 2 };
    const [row] = buildCategoryGroupRows([leaf('/대/소/하나', [], unset), leaf('/대/소/둘', [], unset)], 2);
    expect(row).toMatchObject({ uniqueUnsetMale: 1, totalUnsetMale: 4, uniqueFreeMale: 0, totalFreeMale: 0, uniqueTotal: 1, totalAll: 4 });
  });
});
