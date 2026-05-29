import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ── 공통 유틸 ───────────────────────────────────────────────────

// 지정한 카테고리 노드(또는 미지정)의 하위 leaf 카테고리 목록을 회계연도 기준으로 반환.
// - categoryId 미지정: 해당 연도의 전체 leaf
// - categoryId가 leaf: 그 leaf 1개
// - categoryId가 중간 노드: 그 노드의 path prefix 하위 모든 leaf
// scope 인자는 instructor 역할 필터(scopeCategoriesForRole) 결과.
async function resolveLeafCategories(
  organizationId: string,
  fiscalYear: number,
  categoryId: string | undefined,
  scope: Record<string, unknown>,
): Promise<Array<{ id: string; path: string; name: string; targetCount: number | null; targetUniquePeople: number | null; targetTotalPeople: number | null }>> {
  if (categoryId) {
    const node = await prisma.category.findFirst({
      where: { id: categoryId, organizationId },
      select: { id: true, path: true, isLeaf: true, fiscalYear: true },
    });
    if (!node) throw Object.assign(new Error('사업을 찾을 수 없습니다.'), { status: 404 });
    if (node.isLeaf) {
      const leaf = await prisma.category.findFirst({
        where: { id: node.id, organizationId, ...scope },
        select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
      });
      return leaf ? [leaf] : [];
    }
    // 중간 노드: path prefix 하위 leaf
    return prisma.category.findMany({
      where: {
        organizationId,
        fiscalYear: node.fiscalYear,
        isLeaf: true,
        path: { startsWith: node.path + '/' },
        ...scope,
      },
      select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
      orderBy: { path: 'asc' },
    });
  }

  return prisma.category.findMany({
    where: { organizationId, fiscalYear, isLeaf: true, ...scope },
    select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
    orderBy: { path: 'asc' },
  });
}

function ageBandLabel(birthDate: Date | null, refDate: Date): string {
  if (!birthDate) return '미상';
  let age = refDate.getUTCFullYear() - birthDate.getUTCFullYear();
  const m = refDate.getUTCMonth() - birthDate.getUTCMonth();
  if (m < 0 || (m === 0 && refDate.getUTCDate() < birthDate.getUTCDate())) age--;
  if (age < 0) return '미상';
  if (age >= 90) return '90대 이상';
  const decade = Math.floor(age / 10) * 10;
  return `${decade}대`;
}

// ── 1) 사업 분류별 통계 ─────────────────────────────────────────
// GET /statistics/by-category?from&to&categoryId?
router.get('/by-category', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({
      from: DateStr,
      to: DateStr,
      categoryId: z.string().optional(),
    }).parse(req.query);

    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    const leaves = await resolveLeafCategories(r.organizationId, fiscalYear, q.categoryId, scope);
    if (leaves.length === 0) {
      res.json({ rows: [] });
      return;
    }
    const leafIds = leaves.map((l) => l.id);

    const records = await prisma.performanceRecord.findMany({
      where: {
        organizationId: r.organizationId,
        categoryId: { in: leafIds },
        date: { gte: from, lte: to },
      },
      select: {
        categoryId: true,
        recordType: true,
        date: true,
        session: true,
        clientId: true,
        partnerId: true,
        headCount: true,
        isPaid: true,
        freeMaleCount: true,
        freeFemaleCount: true,
        paidMaleCount: true,
        paidFemaleCount: true,
        client: {
          select: { id: true, profile: { select: { gender: true } } },
        },
      },
    });

    type Bucket = {
      sessions: Set<string>;
      uniqueClients: Set<string>;
      uniquePartners: Set<string>;
      // 실인원 분해 (남/여 × 유료/무료): 같은 clientId+분류는 한 번만
      uniquePaidMale: Set<string>;
      uniquePaidFemale: Set<string>;
      uniqueFreeMale: Set<string>;
      uniqueFreeFemale: Set<string>;
      uniqueUnknown: Set<string>;
      // 연인원
      totalPaidMale: number;
      totalPaidFemale: number;
      totalFreeMale: number;
      totalFreeFemale: number;
      totalUnknown: number; // 성별 미상 등
      totalPartnerHead: number;
      staffSessions: Set<string>;
      staffCount: number;
    };
    const empty = (): Bucket => ({
      sessions: new Set(),
      uniqueClients: new Set(),
      uniquePartners: new Set(),
      uniquePaidMale: new Set(),
      uniquePaidFemale: new Set(),
      uniqueFreeMale: new Set(),
      uniqueFreeFemale: new Set(),
      uniqueUnknown: new Set(),
      totalPaidMale: 0,
      totalPaidFemale: 0,
      totalFreeMale: 0,
      totalFreeFemale: 0,
      totalUnknown: 0,
      totalPartnerHead: 0,
      staffSessions: new Set(),
      staffCount: 0,
    });
    const buckets = new Map<string, Bucket>();
    leafIds.forEach((id) => buckets.set(id, empty()));

    for (const rec of records) {
      const b = buckets.get(rec.categoryId);
      if (!b) continue;
      const sessKey = `${rec.date.toISOString().slice(0, 10)}#${rec.session}`;

      switch (rec.recordType) {
        case 'INDIVIDUAL':
        case 'ATTENDANCE': {
          b.sessions.add(sessKey);
          if (rec.clientId) {
            b.uniqueClients.add(rec.clientId);
            const gender = rec.client?.profile?.gender ?? null;
            const paid = rec.isPaid === true;
            const isMale = gender === 'male';
            const isFemale = gender === 'female';
            if (paid && isMale) { b.uniquePaidMale.add(rec.clientId); b.totalPaidMale += 1; }
            else if (paid && isFemale) { b.uniquePaidFemale.add(rec.clientId); b.totalPaidFemale += 1; }
            else if (!paid && isMale) { b.uniqueFreeMale.add(rec.clientId); b.totalFreeMale += 1; }
            else if (!paid && isFemale) { b.uniqueFreeFemale.add(rec.clientId); b.totalFreeFemale += 1; }
            else { b.uniqueUnknown.add(rec.clientId); b.totalUnknown += 1; }
          }
          break;
        }
        case 'AGGREGATE': {
          b.sessions.add(sessKey);
          b.totalPaidMale += rec.paidMaleCount ?? 0;
          b.totalPaidFemale += rec.paidFemaleCount ?? 0;
          b.totalFreeMale += rec.freeMaleCount ?? 0;
          b.totalFreeFemale += rec.freeFemaleCount ?? 0;
          break;
        }
        case 'PARTNER': {
          b.sessions.add(sessKey);
          if (rec.partnerId) b.uniquePartners.add(rec.partnerId);
          b.totalPartnerHead += rec.headCount ?? 0;
          break;
        }
        case 'STAFF': {
          b.staffSessions.add(sessKey);
          b.staffCount += 1;
          break;
        }
      }
    }

    const rows = leaves.map((leaf) => {
      const b = buckets.get(leaf.id)!;
      // 실인원: clientId 기반(INDIVIDUAL/ATTENDANCE) + AGGREGATE는 행 자체가 1단위
      // AGGREGATE는 식별 불가라 실인원=연인원으로 동일 처리(의사결정 #20 유지)
      // 위 식에는 INDIVIDUAL/ATTENDANCE 연인원도 포함되어 있으므로 분리해 표시:
      // 단순화: 응답에는 분해된 4칸 + 단체 + 직원 합계만 노출. 합계는 프론트에서 계산.
      const uniqueTotal = b.uniqueClients.size + b.uniquePartners.size; // STAFF/AGGREGATE 별도 표시
      const totalAll = b.totalPaidMale + b.totalPaidFemale + b.totalFreeMale + b.totalFreeFemale + b.totalUnknown + b.totalPartnerHead;
      return {
        categoryId: leaf.id,
        name: leaf.name,
        path: leaf.path,
        sessions: b.sessions.size,
        // 실인원 분해 (INDIVIDUAL/ATTENDANCE)
        uniquePaidMale: b.uniquePaidMale.size,
        uniquePaidFemale: b.uniquePaidFemale.size,
        uniqueFreeMale: b.uniqueFreeMale.size,
        uniqueFreeFemale: b.uniqueFreeFemale.size,
        uniqueUnknown: b.uniqueUnknown.size,
        uniqueClientTotal: b.uniqueClients.size,
        // 연인원 분해
        totalPaidMale: b.totalPaidMale,
        totalPaidFemale: b.totalPaidFemale,
        totalFreeMale: b.totalFreeMale,
        totalFreeFemale: b.totalFreeFemale,
        totalUnknown: b.totalUnknown,
        // 단체
        partnerCount: b.uniquePartners.size,
        partnerHead: b.totalPartnerHead,
        // 직원
        staffSessions: b.staffSessions.size,
        staffCount: b.staffCount,
        // 합계
        uniqueTotal,
        totalAll,
        // 목표
        target: {
          count: leaf.targetCount,
          uniquePeople: leaf.targetUniquePeople,
          totalPeople: leaf.targetTotalPeople,
        },
      };
    });

    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

// ── 2) 이용자별 통계 ────────────────────────────────────────────
// GET /statistics/by-client/:clientId?from&to
router.get('/by-client/:clientId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({ from: DateStr, to: DateStr }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');

    const client = await prisma.client.findFirst({
      where: { id: req.params.clientId as string, organizationId: r.organizationId },
      select: {
        id: true,
        clientNumber: true,
        name: true,
        status: true,
        profile: {
          select: {
            gender: true,
            birthDate: true,
            phone: true,
            address: true,
            adminDistrict: { select: { id: true, name: true } },
            incomeBracket: { select: { id: true, name: true } },
          },
        },
      },
    });
    if (!client) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const records = await prisma.performanceRecord.findMany({
      where: {
        organizationId: r.organizationId,
        clientId: client.id,
        recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
        date: { gte: from, lte: to },
      },
      select: {
        date: true,
        session: true,
        categoryId: true,
        category: { select: { id: true, name: true, path: true } },
      },
      orderBy: [{ date: 'asc' }, { session: 'asc' }],
    });

    // 프로그램별 횟수
    const byCategoryMap = new Map<string, { categoryId: string; name: string; path: string; sessions: number }>();
    for (const rec of records) {
      const cat = rec.category;
      if (!cat) continue;
      const existing = byCategoryMap.get(rec.categoryId);
      if (existing) existing.sessions += 1;
      else byCategoryMap.set(rec.categoryId, { categoryId: cat.id, name: cat.name, path: cat.path, sessions: 1 });
    }
    const byCategory = Array.from(byCategoryMap.values()).sort((a, b) => b.sessions - a.sessions);

    const timeline = records.map((rec) => ({
      date: rec.date.toISOString().slice(0, 10),
      session: rec.session,
      categoryId: rec.categoryId,
      categoryName: rec.category?.name ?? '',
      categoryPath: rec.category?.path ?? '',
    }));

    res.json({
      client: {
        id: client.id,
        clientNumber: client.clientNumber,
        name: client.name,
        status: client.status,
        profile: client.profile
          ? {
              gender: client.profile.gender,
              birthDate: client.profile.birthDate ? client.profile.birthDate.toISOString().slice(0, 10) : null,
              phone: client.profile.phone,
              address: client.profile.address,
              adminDistrict: client.profile.adminDistrict,
              incomeBracket: client.profile.incomeBracket,
            }
          : null,
      },
      byCategory,
      timeline,
    });
  } catch (err) {
    next(err);
  }
});

// ── 3) 나이대별 통계 ────────────────────────────────────────────
// GET /statistics/by-age?from&to&categoryId?
router.get('/by-age', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({
      from: DateStr,
      to: DateStr,
      categoryId: z.string().optional(),
    }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    const leaves = await resolveLeafCategories(r.organizationId, fiscalYear, q.categoryId, scope);
    if (leaves.length === 0) {
      res.json({ rows: [] });
      return;
    }
    const leafIds = leaves.map((l) => l.id);

    const records = await prisma.performanceRecord.findMany({
      where: {
        organizationId: r.organizationId,
        categoryId: { in: leafIds },
        recordType: { in: ['INDIVIDUAL', 'ATTENDANCE'] },
        date: { gte: from, lte: to },
      },
      select: {
        clientId: true,
        isPaid: true,
        client: {
          select: {
            id: true,
            profile: { select: { gender: true, birthDate: true } },
          },
        },
      },
    });

    type Row = {
      uniquePaidMale: Set<string>;
      uniquePaidFemale: Set<string>;
      uniqueFreeMale: Set<string>;
      uniqueFreeFemale: Set<string>;
      totalPaidMale: number;
      totalPaidFemale: number;
      totalFreeMale: number;
      totalFreeFemale: number;
    };
    const emptyRow = (): Row => ({
      uniquePaidMale: new Set(),
      uniquePaidFemale: new Set(),
      uniqueFreeMale: new Set(),
      uniqueFreeFemale: new Set(),
      totalPaidMale: 0,
      totalPaidFemale: 0,
      totalFreeMale: 0,
      totalFreeFemale: 0,
    });
    const bands = new Map<string, Row>();
    const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];
    BAND_ORDER.forEach((b) => bands.set(b, emptyRow()));

    const refDate = to; // 기간 종료일 기준 만 나이
    for (const rec of records) {
      if (!rec.clientId) continue;
      const gender = rec.client?.profile?.gender ?? null;
      const band = ageBandLabel(rec.client?.profile?.birthDate ?? null, refDate);
      const row = bands.get(band);
      if (!row) continue;
      const paid = rec.isPaid === true;
      if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += 1; }
      else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += 1; }
      else if (!paid && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += 1; }
      else if (!paid && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += 1; }
      // 성별 미상: 합계 행에만 반영되도록 free 쪽 미상 컬럼 미생성 — v1 단순화
    }

    const rows = BAND_ORDER.map((band) => {
      const row = bands.get(band)!;
      const uniqueTotal = row.uniquePaidMale.size + row.uniquePaidFemale.size + row.uniqueFreeMale.size + row.uniqueFreeFemale.size;
      const total = row.totalPaidMale + row.totalPaidFemale + row.totalFreeMale + row.totalFreeFemale;
      return {
        ageBand: band,
        uniquePaidMale: row.uniquePaidMale.size,
        uniquePaidFemale: row.uniquePaidFemale.size,
        uniqueFreeMale: row.uniqueFreeMale.size,
        uniqueFreeFemale: row.uniqueFreeFemale.size,
        uniqueTotal,
        totalPaidMale: row.totalPaidMale,
        totalPaidFemale: row.totalPaidFemale,
        totalFreeMale: row.totalFreeMale,
        totalFreeFemale: row.totalFreeFemale,
        total,
      };
    });

    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

export default router;
