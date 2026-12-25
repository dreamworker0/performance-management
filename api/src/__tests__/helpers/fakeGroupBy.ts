/**
 * 통계 서비스는 groupBy 로 집계한다(2026-09-25). 유닛 테스트가 "어떤 실적 행이 있을 때 무엇이
 * 나와야 하는가"를 계속 원시 행으로 말할 수 있도록, 원시 행에서 groupBy·성별/생년 조회 응답을
 * 만들어 준다. 실제 DB 에서 옛 구현과 같은지는 통합 테스트(statisticsEquivalence)가 본다.
 */
import type { Mock } from 'vitest';

export type RawRecord = {
  categoryId: string;
  recordType: string;
  date?: Date;
  session?: number;
  clientId?: string | null;
  partnerId?: string | null;
  isPaid?: boolean | null;
  headCount?: number | null;
  freeMaleCount?: number | null;
  freeFemaleCount?: number | null;
  paidMaleCount?: number | null;
  paidFemaleCount?: number | null;
  freeUnknownCount?: number | null;
  paidUnknownCount?: number | null;
  /** 이용자 프로필 — client.findMany 응답으로 나간다. 셋 다 없으면 프로필 없는 이용자다. */
  gender?: 'male' | 'female' | 'other' | null;
  birthDate?: Date | null;
  incomeName?: string | null;
};

interface PrismaStatsMock {
  performanceRecord: { groupBy: unknown };
  client: { findMany: unknown };
}

type GroupByArgs = {
  by: string[];
  where: { recordType?: string | { in: string[] }; categoryId?: { in?: string[] } };
  _count?: unknown;
  _sum?: Record<string, boolean>;
};

export function mockGroupByFrom(prisma: PrismaStatsMock, records: RawRecord[]): void {
  (prisma.performanceRecord.groupBy as Mock).mockImplementation(async (args: GroupByArgs) => {
    const rt = args.where.recordType;
    const leafIds = args.where.categoryId?.in;
    const matches = (r: RawRecord) =>
      (rt === undefined || (typeof rt === 'string' ? r.recordType === rt : rt.in.includes(r.recordType))) &&
      (leafIds === undefined || leafIds.includes(r.categoryId));
    const groups = new Map<string, { key: Record<string, unknown>; rows: RawRecord[] }>();
    for (const r of records.filter(matches)) {
      const key = Object.fromEntries(args.by.map((k) => [k, (r as Record<string, unknown>)[k] ?? null]));
      const id = JSON.stringify(key);
      const g = groups.get(id) ?? { key, rows: [] };
      g.rows.push(r);
      groups.set(id, g);
    }
    return [...groups.values()].map(({ key, rows }) => ({
      ...key,
      ...(args._count ? { _count: { _all: rows.length } } : {}),
      ...(args._sum
        ? {
            _sum: Object.fromEntries(
              Object.keys(args._sum).map((f) => {
                const vals = rows.map((r) => (r as Record<string, unknown>)[f] as number | null | undefined);
                return [f, vals.some((v) => v != null) ? vals.reduce<number>((acc, v) => acc + (v ?? 0), 0) : null];
              }),
            ),
          }
        : {}),
    }));
  });

  const profiles = new Map<string, RawRecord>();
  for (const r of records) if (r.clientId && !profiles.has(r.clientId)) profiles.set(r.clientId, r);
  (prisma.client.findMany as Mock).mockResolvedValueOnce(
    [...profiles].map(([id, r]) => ({
      id,
      profile:
        r.gender !== undefined || r.birthDate !== undefined || r.incomeName !== undefined
          ? {
              gender: r.gender ?? null,
              birthDate: r.birthDate ?? null,
              incomeBracket: r.incomeName ? { name: r.incomeName } : null,
            }
          : null,
    })),
  );
}
