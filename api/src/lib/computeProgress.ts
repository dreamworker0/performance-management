import { prisma } from './prisma.js';

/**
 * 진척률 계산 — 사업(leaf) 단위, 1년 기간.
 *
 * 5유형별 분기 집계:
 *  - INDIVIDUAL/ATTENDANCE: distinct clientId = 실인원, COUNT = 연인원, distinct (date,session) = 회수
 *  - STAFF: distinct participantUserId = 실인원, COUNT = 연인원, distinct (date,session) = 회수
 *  - AGGREGATE: COUNT(rows) = 실인원(행 자체가 1회 진행 의미), SUM(4칸) = 연인원, COUNT = 회수
 *  - PARTNER: distinct partnerId = 실인원, SUM(headCount) = 연인원, COUNT = 회수
 *
 * 합산 정책: 각 유형의 실인원·연인원·회수를 그대로 더한다.
 * — INDIVIDUAL 10명 + AGGREGATE 3행 + PARTNER 2단체 → 실인원 = 15 (의사결정 #20)
 */
export type ProgressBreakdown = {
  uniquePeople: number;
  totalPeople: number;
  sessions: number;
};

export type ProgressResult = {
  categoryId: string;
  year: number;
  total: ProgressBreakdown;
  byType: {
    INDIVIDUAL: ProgressBreakdown;
    ATTENDANCE: ProgressBreakdown;
    AGGREGATE: ProgressBreakdown;
    PARTNER: ProgressBreakdown;
    STAFF: ProgressBreakdown;
  };
  target: {
    count: number | null;
    uniquePeople: number | null;
    totalPeople: number | null;
  };
};

const ZERO: ProgressBreakdown = { uniquePeople: 0, totalPeople: 0, sessions: 0 };

function sumBreakdown(...parts: ProgressBreakdown[]): ProgressBreakdown {
  return parts.reduce(
    (acc, p) => ({
      uniquePeople: acc.uniquePeople + p.uniquePeople,
      totalPeople: acc.totalPeople + p.totalPeople,
      sessions: acc.sessions + p.sessions,
    }),
    { ...ZERO },
  );
}

export async function computeProgress(
  organizationId: string,
  categoryId: string,
  year: number,
): Promise<ProgressResult> {
  const from = new Date(`${year}-01-01`);
  const to = new Date(`${year}-12-31`);

  // leaf 확인 + 목표치 동봉
  const category = await prisma.category.findFirst({
    where: { id: categoryId, organizationId },
    select: {
      id: true,
      isLeaf: true,
      targetCount: true,
      targetUniquePeople: true,
      targetTotalPeople: true,
    },
  });
  if (!category) throw { status: 404, message: '사업을 찾을 수 없습니다.' };
  if (!category.isLeaf) throw { status: 400, message: '진척률은 사업 단위(leaf)에만 계산됩니다.' };

  const records = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      categoryId,
      date: { gte: from, lte: to },
    },
    select: {
      recordType: true,
      clientId: true,
      participantUserId: true,
      partnerId: true,
      headCount: true,
      freeMaleCount: true,
      freeFemaleCount: true,
      paidMaleCount: true,
      paidFemaleCount: true,
      freeUnknownCount: true,
      paidUnknownCount: true,
      date: true,
      session: true,
    },
  });

  // 유형별 버킷
  const individualClients = new Set<string>();
  const attendanceClients = new Set<string>();
  const staffUsers = new Set<string>();
  const partnerOrgs = new Set<string>();
  const indivSessions = new Set<string>();
  const attendSessions = new Set<string>();
  const staffSessions = new Set<string>();

  let indivCount = 0;
  let attendCount = 0;
  let staffCount = 0;

  let aggRows = 0;
  let aggTotal = 0;

  let partnerRows = 0;
  let partnerHead = 0;

  for (const r of records) {
    const sessKey = `${r.date.toISOString().slice(0, 10)}#${r.session}`;
    switch (r.recordType) {
      case 'INDIVIDUAL':
        if (r.clientId) individualClients.add(r.clientId);
        indivSessions.add(sessKey);
        indivCount += 1;
        break;
      case 'ATTENDANCE':
        if (r.clientId) attendanceClients.add(r.clientId);
        attendSessions.add(sessKey);
        attendCount += 1;
        break;
      case 'STAFF':
        if (r.participantUserId) staffUsers.add(r.participantUserId);
        staffSessions.add(sessKey);
        staffCount += 1;
        break;
      case 'AGGREGATE':
        aggRows += 1;
        aggTotal +=
          (r.freeMaleCount ?? 0) +
          (r.freeFemaleCount ?? 0) +
          (r.paidMaleCount ?? 0) +
          (r.paidFemaleCount ?? 0) +
          (r.freeUnknownCount ?? 0) +
          (r.paidUnknownCount ?? 0);
        break;
      case 'PARTNER':
        if (r.partnerId) partnerOrgs.add(r.partnerId);
        partnerRows += 1;
        partnerHead += r.headCount ?? 0;
        break;
    }
  }

  const byType = {
    INDIVIDUAL: {
      uniquePeople: individualClients.size,
      totalPeople: indivCount,
      sessions: indivSessions.size,
    },
    ATTENDANCE: {
      uniquePeople: attendanceClients.size,
      totalPeople: attendCount,
      sessions: attendSessions.size,
    },
    STAFF: {
      uniquePeople: staffUsers.size,
      totalPeople: staffCount,
      sessions: staffSessions.size,
    },
    AGGREGATE: {
      uniquePeople: aggRows,
      totalPeople: aggTotal,
      sessions: aggRows,
    },
    PARTNER: {
      uniquePeople: partnerOrgs.size,
      totalPeople: partnerHead,
      sessions: partnerRows,
    },
  };

  const total = sumBreakdown(
    byType.INDIVIDUAL,
    byType.ATTENDANCE,
    byType.STAFF,
    byType.AGGREGATE,
    byType.PARTNER,
  );

  return {
    categoryId,
    year,
    total,
    byType,
    target: {
      count: category.targetCount,
      uniquePeople: category.targetUniquePeople,
      totalPeople: category.targetTotalPeople,
    },
  };
}
