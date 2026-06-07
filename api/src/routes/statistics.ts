import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { scopeCategoriesForRole } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ── 공통 유틸 ───────────────────────────────────────────────────

type LeafCategory = { id: string; path: string; name: string; targetCount: number | null; targetUniquePeople: number | null; targetTotalPeople: number | null };

// 콤마 구분 문자열 또는 반복 쿼리 파라미터를 문자열 배열로 정규화
function parseCategoryIds(raw: string | string[] | undefined): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.flatMap((s) => s.split(',').map((v) => v.trim())).filter(Boolean);
  return raw.split(',').map((v) => v.trim()).filter(Boolean);
}

// 지정한 카테고리 노드(또는 미지정)의 하위 leaf 카테고리 목록을 회계연도 기준으로 반환.
// - categoryIds 비어있음: 해당 연도의 전체 leaf
// - categoryId가 leaf: 그 leaf 1개
// - categoryId가 중간 노드: 그 노드의 path prefix 하위 모든 leaf
// scope 인자는 instructor 역할 필터(scopeCategoriesForRole) 결과.
async function resolveLeafCategories(
  organizationId: string,
  fiscalYear: number,
  categoryIds: string[],
  scope: Record<string, unknown>,
): Promise<LeafCategory[]> {
  if (categoryIds.length > 0) {
    // 각 categoryId를 개별 resolve 후 병합 (중복 제거)
    const resultMap = new Map<string, LeafCategory>();
    for (const categoryId of categoryIds) {
      const node = await prisma.category.findFirst({
        where: { id: categoryId, organizationId },
        select: { id: true, path: true, isLeaf: true, fiscalYear: true },
      });
      if (!node) continue; // 존재하지 않는 ID는 건너뜀
      if (node.isLeaf) {
        const leaf = await prisma.category.findFirst({
          where: { id: node.id, organizationId, ...scope },
          select: { id: true, path: true, name: true, targetCount: true, targetUniquePeople: true, targetTotalPeople: true },
        });
        if (leaf) resultMap.set(leaf.id, leaf);
      } else {
        // 중간 노드: path prefix 하위 leaf
        const children = await prisma.category.findMany({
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
        for (const c of children) resultMap.set(c.id, c);
      }
    }
    return Array.from(resultMap.values()).sort((a, b) => a.path.localeCompare(b.path));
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

// ── 이용자 추가 필드(커스텀 필드) 통계 집계 유틸 ────────────────
// Organization.clientExtraFieldsDef(JSON) 중 analyze=true && select/number/date 만 통계 대상.
type GenderBucket = { male: number; female: number; unknown: number };

type AnalyzeField = {
  key: string;
  label: string;
  type: 'select' | 'number' | 'date';
  options?: string[];
  bucketSize?: number;
  dateGranularity: 'year' | 'month';
};

// org.clientExtraFieldsDef(unknown JSON)에서 통계 대상 필드만 안전하게 추린다.
function loadAnalyzeFields(defRaw: unknown): AnalyzeField[] {
  if (!Array.isArray(defRaw)) return [];
  const out: AnalyzeField[] = [];
  for (const d of defRaw as Array<Record<string, unknown>>) {
    if (!d || d.analyze !== true) continue;
    const type = d.type;
    if (type !== 'select' && type !== 'number' && type !== 'date') continue;
    out.push({
      key: String(d.key),
      label: String(d.label),
      type,
      options: Array.isArray(d.options) ? (d.options as unknown[]).map(String) : undefined,
      bucketSize: typeof d.bucketSize === 'number' ? d.bucketSize : undefined,
      dateGranularity: d.dateGranularity === 'month' ? 'month' : 'year',
    });
  }
  return out;
}

// 추가 필드 원시값 → 버킷 라벨. 빈 값/형식 오류면 null(집계 제외).
function extraBucketLabel(def: AnalyzeField, raw: unknown): string | null {
  const values = raw as Record<string, unknown> | null | undefined;
  const v = values?.[def.key];
  if (v == null || v === '') return null;
  if (def.type === 'select') return String(v);
  if (def.type === 'number') {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    if (def.bucketSize && def.bucketSize > 0) {
      const lo = Math.floor(n / def.bucketSize) * def.bucketSize;
      return `${lo}~${lo + def.bucketSize - 1}`;
    }
    return String(n);
  }
  // date: 'yyyy-mm-dd'
  const s = String(v);
  return def.dateGranularity === 'month' ? s.slice(0, 7) : s.slice(0, 4);
}

// 필드별 누적 맵(label→성별버킷)을 응답용 items 배열로 정렬·변환.
function buildExtraItems(field: AnalyzeField, m: Map<string, GenderBucket>) {
  const entries = Array.from(m.entries())
    .map(([value, b]) => ({ value, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
    .filter((it) => it.total > 0);

  if (field.type === 'select' && field.options && field.options.length > 0) {
    const idx = new Map(field.options.map((o, i) => [o, i] as const));
    entries.sort((a, b) => {
      const ia = idx.get(a.value) ?? Number.MAX_SAFE_INTEGER;
      const ib = idx.get(b.value) ?? Number.MAX_SAFE_INTEGER;
      return ia !== ib ? ia - ib : b.total - a.total;
    });
  } else if (field.type === 'number' || field.type === 'date') {
    entries.sort((a, b) => {
      const na = parseInt(a.value, 10);
      const nb = parseInt(b.value, 10);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return a.value.localeCompare(b.value);
    });
  } else {
    entries.sort((a, b) => b.total - a.total);
  }
  return entries;
}

// 분석 필드 목록으로 빈 누적 맵 묶음을 만든다.
function initExtraMaps(fields: AnalyzeField[]): Map<string, Map<string, GenderBucket>> {
  const m = new Map<string, Map<string, GenderBucket>>();
  fields.forEach((f) => m.set(f.key, new Map()));
  return m;
}

// 한 이용자의 extraValues를 분석 필드 누적 맵에 반영.
function accumulateExtra(
  fields: AnalyzeField[],
  maps: Map<string, Map<string, GenderBucket>>,
  extraValues: unknown,
  gKey: keyof GenderBucket,
) {
  for (const f of fields) {
    const label = extraBucketLabel(f, extraValues);
    if (label === null) continue;
    const inner = maps.get(f.key)!;
    const b = inner.get(label) ?? { male: 0, female: 0, unknown: 0 };
    b[gKey] += 1;
    inner.set(label, b);
  }
}

// 누적 맵 묶음 → 응답 extra 배열.
function buildExtraResponse(fields: AnalyzeField[], maps: Map<string, Map<string, GenderBucket>>) {
  return fields
    .map((f) => ({ key: f.key, label: f.label, type: f.type, items: buildExtraItems(f, maps.get(f.key)!) }))
    .filter((e) => e.items.length > 0);
}

// ── 1) 사업 분류별 통계 ─────────────────────────────────────────
// GET /statistics/by-category?from&to&categoryIds=a,b,c (또는 categoryId=단일)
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
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);

    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    // categoryIds 우선, categoryId 하위호환
    const ids = parseCategoryIds(q.categoryIds) || (q.categoryId ? [q.categoryId] : []);
    const leaves = await resolveLeafCategories(r.organizationId, fiscalYear, ids, scope);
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
// GET /statistics/by-age?from&to&categoryId? (또는 categoryIds=a,b,c)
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
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    const ids = parseCategoryIds(q.categoryIds) || (q.categoryId ? [q.categoryId] : []);
    const leaves = await resolveLeafCategories(r.organizationId, fiscalYear, ids, scope);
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
        categoryId: true,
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
    const buckets = new Map<string, Row>();
    const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];

    const refDate = to; // 기간 종료일 기준 만 나이
    for (const rec of records) {
      if (!rec.clientId) continue;
      const gender = rec.client?.profile?.gender ?? null;
      const band = ageBandLabel(rec.client?.profile?.birthDate ?? null, refDate);
      const key = `${rec.categoryId}#${band}`;
      if (!buckets.has(key)) {
        buckets.set(key, emptyRow());
      }
      const row = buckets.get(key)!;
      const paid = rec.isPaid === true;
      if (paid && gender === 'male') { row.uniquePaidMale.add(rec.clientId); row.totalPaidMale += 1; }
      else if (paid && gender === 'female') { row.uniquePaidFemale.add(rec.clientId); row.totalPaidFemale += 1; }
      else if (!paid && gender === 'male') { row.uniqueFreeMale.add(rec.clientId); row.totalFreeMale += 1; }
      else if (!paid && gender === 'female') { row.uniqueFreeFemale.add(rec.clientId); row.totalFreeFemale += 1; }
    }

    const rows = [];
    for (const leaf of leaves) {
      for (const band of BAND_ORDER) {
        const key = `${leaf.id}#${band}`;
        const row = buckets.get(key) || emptyRow();
        const uniqueTotal = row.uniquePaidMale.size + row.uniquePaidFemale.size + row.uniqueFreeMale.size + row.uniqueFreeFemale.size;
        const total = row.totalPaidMale + row.totalPaidFemale + row.totalFreeMale + row.totalFreeFemale;
        
        rows.push({
          categoryId: leaf.id,
          name: leaf.name,
          path: leaf.path,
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
        });
      }
    }

    res.json({ rows });
  } catch (err) {
    next(err);
  }
});

// ── 4) 실적 통계 종합 (그래프용) ────────────────────────────────
// GET /statistics/performance-overview?from&to&categoryId?(또는 categoryIds=a,b,c)
// 선택 기간·사업의 실적을 종합 집계: KPI(실인원/개별·대량 연인원) + 성별·나이·소득·유료무료 + 사업별 표
router.get('/performance-overview', async (req: Request, res: Response, next: NextFunction) => {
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
      categoryIds: z.union([z.string(), z.array(z.string())]).optional(),
    }).parse(req.query);

    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    const ids = parseCategoryIds(q.categoryIds) || (q.categoryId ? [q.categoryId] : []);
    const leaves = await resolveLeafCategories(r.organizationId, fiscalYear, ids, scope);
    if (leaves.length === 0) {
      res.json({
        uniqueClients: 0, individualTotal: 0, aggregateTotal: 0,
        breakdown: { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 },
        age: [], income: [], byCategory: [], extra: [],
      });
      return;
    }
    const leafIds = leaves.map((l) => l.id);
    const leafMeta = new Map(leaves.map((l) => [l.id, { name: l.name, path: l.path }]));

    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      select: { clientExtraFieldsDef: true },
    });
    const analyzeFields = loadAnalyzeFields(org?.clientExtraFieldsDef);

    const records = await prisma.performanceRecord.findMany({
      where: {
        organizationId: r.organizationId,
        categoryId: { in: leafIds },
        date: { gte: from, lte: to },
      },
      select: {
        categoryId: true,
        recordType: true,
        clientId: true,
        partnerId: true,
        headCount: true,
        isPaid: true,
        freeMaleCount: true,
        freeFemaleCount: true,
        paidMaleCount: true,
        paidFemaleCount: true,
        client: {
          select: {
            id: true,
            profile: {
              select: {
                gender: true,
                birthDate: true,
                incomeBracket: { select: { name: true } },
                extraValues: analyzeFields.length > 0,
              },
            },
          },
        },
      },
    });

    const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];
    const refDate = to;

    // 전역 KPI
    const uniqueClients = new Set<string>();
    let individualTotal = 0;
    let aggregateTotal = 0;

    // 성별 × 유료무료 (개별 연인원)
    const breakdown = { paidMale: 0, paidFemale: 0, paidUnknown: 0, freeMale: 0, freeFemale: 0, freeUnknown: 0 };

    // 나이대별 (개별 연인원)
    type GBucket = { male: number; female: number; unknown: number };
    const ageMap = new Map<string, GBucket>();
    BAND_ORDER.forEach((b) => ageMap.set(b, { male: 0, female: 0, unknown: 0 }));
    // 소득구분별 (개별 연인원)
    const incomeMap = new Map<string, GBucket>();
    // 기관 추가 필드별 (개별 연인원)
    const extraMaps = initExtraMaps(analyzeFields);
    // 사업별 (연인원 전체유형 + 실인원 distinct)
    const catMap = new Map<string, { name: string; path: string; total: number; unique: Set<string> }>();
    leafIds.forEach((id) => {
      const m = leafMeta.get(id)!;
      catMap.set(id, { name: m.name, path: m.path, total: 0, unique: new Set() });
    });

    for (const rec of records) {
      const cat = catMap.get(rec.categoryId);
      if (!cat) continue;

      switch (rec.recordType) {
        case 'INDIVIDUAL':
        case 'ATTENDANCE': {
          individualTotal += 1;
          cat.total += 1;
          if (rec.clientId) {
            uniqueClients.add(rec.clientId);
            cat.unique.add(rec.clientId);
          }
          const gender = rec.client?.profile?.gender ?? null;
          const paid = rec.isPaid === true;
          const gKey: keyof GBucket = gender === 'male' ? 'male' : gender === 'female' ? 'female' : 'unknown';

          if (paid && gender === 'male') breakdown.paidMale += 1;
          else if (paid && gender === 'female') breakdown.paidFemale += 1;
          else if (paid) breakdown.paidUnknown += 1;
          else if (gender === 'male') breakdown.freeMale += 1;
          else if (gender === 'female') breakdown.freeFemale += 1;
          else breakdown.freeUnknown += 1;

          const band = ageBandLabel(rec.client?.profile?.birthDate ?? null, refDate);
          const ageB = ageMap.get(band) ?? { male: 0, female: 0, unknown: 0 };
          ageB[gKey] += 1;
          ageMap.set(band, ageB);

          const incomeName = rec.client?.profile?.incomeBracket?.name ?? '미지정';
          const incB = incomeMap.get(incomeName) ?? { male: 0, female: 0, unknown: 0 };
          incB[gKey] += 1;
          incomeMap.set(incomeName, incB);

          if (analyzeFields.length > 0) {
            accumulateExtra(analyzeFields, extraMaps, rec.client?.profile?.extraValues, gKey);
          }
          break;
        }
        case 'AGGREGATE': {
          const sum = (rec.paidMaleCount ?? 0) + (rec.paidFemaleCount ?? 0) + (rec.freeMaleCount ?? 0) + (rec.freeFemaleCount ?? 0);
          aggregateTotal += sum;
          cat.total += sum;
          break;
        }
        case 'PARTNER': {
          const head = rec.headCount ?? 0;
          aggregateTotal += head;
          cat.total += head;
          break;
        }
        // STAFF는 합계에서 제외
      }
    }

    const age = BAND_ORDER
      .map((band) => {
        const b = ageMap.get(band)!;
        return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
      })
      .filter((b) => b.total > 0);

    const income = Array.from(incomeMap.entries())
      .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
      .filter((b) => b.total > 0)
      .sort((a, b) => b.total - a.total);

    const byCategory = Array.from(catMap.values())
      .map((c) => ({ name: c.name, path: c.path, total: c.total, unique: c.unique.size }))
      .filter((c) => c.total > 0 || c.unique > 0)
      .sort((a, b) => b.total - a.total);

    res.json({
      uniqueClients: uniqueClients.size,
      individualTotal,
      aggregateTotal,
      breakdown,
      age,
      income,
      byCategory,
      extra: buildExtraResponse(analyzeFields, extraMaps),
    });
  } catch (err) {
    next(err);
  }
});

// ── 5) 회원(전체 등록 이용자) 인구통계 ──────────────────────────
// GET /statistics/members
// 기간과 무관하게 기관에 등록된 전체 이용자의 성별·나이대·소득구분·행정동 분포를 집계
router.get('/members', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }

    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      select: { clientExtraFieldsDef: true },
    });
    const analyzeFields = loadAnalyzeFields(org?.clientExtraFieldsDef);

    const clients = await prisma.client.findMany({
      where: { organizationId: r.organizationId },
      select: {
        id: true,
        profile: {
          select: {
            gender: true,
            birthDate: true,
            incomeBracket: { select: { name: true } },
            adminDistrict: { select: { name: true } },
            extraValues: analyzeFields.length > 0,
          },
        },
      },
    });

    const BAND_ORDER = ['0대', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80대', '90대 이상', '미상'];
    const refDate = new Date();

    type GBucket = { male: number; female: number; unknown: number };
    const mkG = (): GBucket => ({ male: 0, female: 0, unknown: 0 });

    const gender = { male: 0, female: 0, unknown: 0 };
    const ageMap = new Map<string, GBucket>();
    BAND_ORDER.forEach((b) => ageMap.set(b, mkG()));
    const incomeMap = new Map<string, GBucket>();
    const districtMap = new Map<string, number>();
    const extraMaps = initExtraMaps(analyzeFields);

    for (const c of clients) {
      const g = c.profile?.gender ?? null;
      const gKey: keyof GBucket = g === 'male' ? 'male' : g === 'female' ? 'female' : 'unknown';
      gender[gKey] += 1;

      const band = ageBandLabel(c.profile?.birthDate ?? null, refDate);
      ageMap.get(band)![gKey] += 1;

      const incomeName = c.profile?.incomeBracket?.name ?? '미지정';
      const incB = incomeMap.get(incomeName) ?? mkG();
      incB[gKey] += 1;
      incomeMap.set(incomeName, incB);

      const districtName = c.profile?.adminDistrict?.name ?? '미지정';
      districtMap.set(districtName, (districtMap.get(districtName) ?? 0) + 1);

      if (analyzeFields.length > 0) {
        accumulateExtra(analyzeFields, extraMaps, c.profile?.extraValues, gKey);
      }
    }

    const age = BAND_ORDER
      .map((band) => {
        const b = ageMap.get(band)!;
        return { band, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown };
      })
      .filter((b) => b.total > 0);

    const income = Array.from(incomeMap.entries())
      .map(([name, b]) => ({ name, male: b.male, female: b.female, unknown: b.unknown, total: b.male + b.female + b.unknown }))
      .filter((b) => b.total > 0)
      .sort((a, b) => b.total - a.total);

    const district = Array.from(districtMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    res.json({
      total: clients.length,
      gender,
      age,
      income,
      district,
      extra: buildExtraResponse(analyzeFields, extraMaps),
    });
  } catch (err) {
    next(err);
  }
});

// ── 6) 운영 모니터링 ────────────────────────────────────────────
// GET /statistics/activity-monitor?from&to
// 현황판 전용. 기간 내:
//  - recentRecords: 최근 입력된 실적 N건 (누가/어떤 사업/언제)
//  - uninputCategories: 실적이 0건인 활성 leaf 사업 + 담당자명
//  - employeeActivity: 직원별 입력 건수 (0건 = 미입력 직원). instructor는 타인 미노출.
// instructor 역할은 본인 스코프(scopeCategoriesForRole) 사업만 집계한다.
router.get('/activity-monitor', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) {
      res.status(403).json({ error: '기관에 소속되지 않은 사용자입니다.' });
      return;
    }
    const q = z.object({ from: DateStr, to: DateStr }).parse(req.query);
    const from = new Date(q.from + 'T00:00:00Z');
    const to = new Date(q.to + 'T00:00:00Z');
    const fiscalYear = from.getUTCFullYear();
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, fiscalYear, r.teamId);

    // 기간/연도 스코프 내 활성 leaf 사업
    const leaves = await prisma.category.findMany({
      where: { organizationId: r.organizationId, fiscalYear, isLeaf: true, isActive: true, ...scope },
      select: { id: true, name: true, path: true, assignedUserIds: true, instructorUserIds: true },
      orderBy: { path: 'asc' },
    });
    const leafIds = leaves.map((l) => l.id);

    if (leafIds.length === 0) {
      res.json({ recentRecords: [], uninputCategories: [], employeeActivity: [] });
      return;
    }

    // 기간 내 실적이 존재하는 사업 id
    const withRecords = await prisma.performanceRecord.groupBy({
      by: ['categoryId'],
      where: { organizationId: r.organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
    });
    const activeCatIds = new Set(withRecords.map((g) => g.categoryId));

    // 미입력 사업 + 담당자/강사 이름
    const uninputLeaves = leaves.filter((l) => !activeCatIds.has(l.id));
    const assigneeIds = Array.from(
      new Set(uninputLeaves.flatMap((l) => [...l.assignedUserIds, ...l.instructorUserIds])),
    );
    const assigneeUsers = assigneeIds.length
      ? await prisma.user.findMany({
          where: { id: { in: assigneeIds }, organizationId: r.organizationId },
          select: { id: true, name: true },
        })
      : [];
    const nameById = new Map(assigneeUsers.map((u) => [u.id, u.name]));
    const uninputCategories = uninputLeaves.map((l) => ({
      id: l.id,
      name: l.name,
      path: l.path,
      assignees: Array.from(new Set([...l.assignedUserIds, ...l.instructorUserIds]))
        .map((uid) => nameById.get(uid))
        .filter((n): n is string => Boolean(n)),
    }));

    // 최근 입력 활동 (최근 입력순 10건)
    const recent = await prisma.performanceRecord.findMany({
      where: { organizationId: r.organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        date: true,
        recordType: true,
        createdAt: true,
        category: { select: { name: true, path: true } },
        createdBy: { select: { name: true } },
      },
    });
    const recentRecords = recent.map((rec) => ({
      id: rec.id,
      date: rec.date.toISOString().slice(0, 10),
      recordType: rec.recordType,
      categoryName: rec.category.name,
      categoryPath: rec.category.path,
      createdByName: rec.createdBy.name,
      createdAt: rec.createdAt.toISOString(),
    }));

    // 직원별 입력 현황 — instructor는 타인 활동을 보지 않는다.
    let employeeActivity: Array<{ id: string; name: string; role: string; count: number }> = [];
    if (r.role !== 'instructor') {
      const grouped = await prisma.performanceRecord.groupBy({
        by: ['createdById'],
        where: { organizationId: r.organizationId, categoryId: { in: leafIds }, date: { gte: from, lte: to } },
        _count: { _all: true },
      });
      const countById = new Map(grouped.map((g) => [g.createdById, g._count._all]));
      const employees = await prisma.user.findMany({
        where: {
          organizationId: r.organizationId,
          status: 'active',
          role: { in: ['teamLeader', 'employee', 'instructor', 'nutritionist'] },
          // 팀장은 자기 팀 직원의 입력 현황만 본다.
          ...(r.role === 'teamLeader' ? { teamId: r.teamId } : {}),
        },
        select: { id: true, name: true, role: true },
      });
      employeeActivity = employees
        .map((e) => ({ id: e.id, name: e.name, role: e.role, count: countById.get(e.id) ?? 0 }))
        .sort((a, b) => a.count - b.count || a.name.localeCompare(b.name));
    }

    res.json({ recentRecords, uninputCategories, employeeActivity });
  } catch (err) {
    next(err);
  }
});

export default router;
