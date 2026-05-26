import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { canEditRecord, scopeCategoriesForRole } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { isHttpError } from '../lib/httpError.js';

const router = Router();


// ── Zod 스키마 (유형별 분기) ────────────────────────────────────
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const IndividualSchema = z.object({
  recordType: z.enum(['INDIVIDUAL', 'ATTENDANCE']),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  clientId: z.string(),
  isPaid: z.boolean().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

const AggregateSchema = z.object({
  recordType: z.literal('AGGREGATE'),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  freeMaleCount: z.number().int().min(0).default(0),
  freeFemaleCount: z.number().int().min(0).default(0),
  paidMaleCount: z.number().int().min(0).default(0),
  paidFemaleCount: z.number().int().min(0).default(0),
  extraValues: z.record(z.union([z.string(), z.number()])).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

const PartnerSchema = z.object({
  recordType: z.literal('PARTNER'),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  partnerId: z.string(),
  headCount: z.number().int().min(1),
  isPaid: z.boolean().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

const StaffSchema = z.object({
  recordType: z.literal('STAFF'),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  participantUserId: z.string(),
  note: z.string().trim().max(500).nullable().optional(),
});

const BulkAttendanceSchema = z.object({
  recordType: z.enum(['ATTENDANCE', 'STAFF']),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  entries: z.array(
    z.object({
      clientId: z.string().optional(),
      participantUserId: z.string().optional(),
      isPaid: z.boolean().nullable().optional(),
    })
  ).min(1).max(500),
});

type IndividualData = z.infer<typeof IndividualSchema>;
type AggregateData = z.infer<typeof AggregateSchema>;
type PartnerData = z.infer<typeof PartnerSchema>;
type StaffData = z.infer<typeof StaffSchema>;
type PerformancePayload = IndividualData | AggregateData | PartnerData | StaffData;

interface PerformanceRecordInput {
  categoryId?: string;
  date?: string;
  session?: number;
  recordType?: "INDIVIDUAL" | "ATTENDANCE" | "AGGREGATE" | "PARTNER" | "STAFF";
  clientId?: string;
  participantUserId?: string;
  partnerId?: string;
  headCount?: number;
  freeMaleCount?: number;
  freeFemaleCount?: number;
  paidMaleCount?: number;
  paidFemaleCount?: number;
  extraValues?: Record<string, string | number>;
  isPaid?: boolean | null;
  note?: string | null;
}

// 대량 집계(AGGREGATE) 일괄 등록: 행마다 사업·날짜·4칸이 다르다.
const BulkAggregateSchema = z.object({
  rows: z.array(
    z.object({
      categoryId: z.string(),
      date: DateStr,
      session: z.number().int().min(1).default(1),
      freeMaleCount: z.number().int().min(0).default(0),
      freeFemaleCount: z.number().int().min(0).default(0),
      paidMaleCount: z.number().int().min(0).default(0),
      paidFemaleCount: z.number().int().min(0).default(0),
      extraValues: z.record(z.union([z.string(), z.number()])).optional(),
      note: z.string().trim().max(500).nullable().optional(),
    })
  ).min(1).max(500),
});

// ── 유틸: leaf 검증 + isInternal 체크 + 회계연도 일치 검증 ───────
async function assertValidCategory(
  r: AuthenticatedRequest,
  categoryId: string,
  recordType: string,
  dateStr?: string,
) {
  const category = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!category || category.organizationId !== r.organizationId) {
    throw { status: 404, message: '사업을 찾을 수 없습니다.' };
  }
  if (!category.isLeaf) {
    throw { status: 400, message: '실적은 사업 단위(leaf)에만 입력할 수 있습니다.' };
  }
  if (recordType === 'STAFF' && !category.isInternal) {
    throw { status: 400, message: 'STAFF 유형은 직원 대상 사업(isInternal=true)에만 입력할 수 있습니다.' };
  }
  if (r.role === 'instructor') {
    // 개인 담당자이면 허용
    if (category.assignedUserIds.includes(r.uid)) {
      // ok
    } else if (category.assignedUserIds.length === 0 && category.assignedTeamIds.length === 0) {
      // 미지정(전원 허용)
    } else {
      // 팀 담당 여부 확인 (미들웨어 캐싱을 통해 DB 추가 조회 제거)
      const teamId = r.teamId;
      if (!teamId || !category.assignedTeamIds.includes(teamId)) {
        throw { status: 403, message: '담당 사업이 아닙니다.' };
      }
    }
  }
  // 회계연도 일치 검증 — 입력일자의 회계연도(양력 1월 시작)가 카테고리 fiscalYear와 같아야 한다.
  if (dateStr) {
    const fy = fiscalYearOf(new Date(dateStr + 'T00:00:00Z'));
    if (category.fiscalYear !== fy) {
      throw {
        status: 400,
        message: `이 사업은 ${category.fiscalYear}년도 트리에 속해 있어 ${fy}년도 일자(${dateStr})로는 입력할 수 없습니다.`,
      };
    }
  }
  return category;
}

function isPrismaError(err: unknown): err is { code: string; meta?: { target?: string[] } } {
  return !!err && typeof err === 'object' && 'code' in err;
}

function sendUniqueError(res: Response, recordType: string) {
  const map: Record<string, string> = {
    INDIVIDUAL: '같은 이용자가 이미 등록되어 있습니다.',
    ATTENDANCE: '같은 이용자가 이미 등록되어 있습니다.',
    PARTNER: '같은 단체가 이미 등록되어 있습니다.',
    STAFF: '같은 직원이 이미 등록되어 있습니다.',
  };
  res.status(409).json({ error: map[recordType] ?? '중복된 실적입니다.' });
}

// ── 목록 조회 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { categoryId, recordType, from, to, mode, limit, offset } = req.query as Record<string, string | undefined>;

    // instructor 스코프: 본인 담당 카테고리에 한정 (미들웨어 teamId 전달로 쿼리 최적화)
    const scope = await scopeCategoriesForRole(r.organizationId, r.role, r.uid, undefined, r.teamId);
    const scopedCategoryFilter = scope.id
      ? { categoryId: scope.id as { in: string[] } }
      : {};

    const takeVal = limit ? Math.min(Number(limit), 1000) : 1000;
    const skipVal = offset ? Number(offset) : undefined;

    // 경량(light) 모드 파라미터 분기 처리 - include 조인 항목 최소화로 DB CPU 및 메모리 절감
    const queryOptions: Record<string, unknown> = {
      where: {
        organizationId: r.organizationId,
        ...scopedCategoryFilter,
        ...(categoryId && { categoryId }),
        ...(recordType && { recordType: recordType as never }),
        ...(from && to && { date: { gte: new Date(from), lte: new Date(to) } }),
      },
      orderBy: [{ date: 'desc' }, { session: 'asc' }],
      take: takeVal,
      skip: skipVal,
    };

    if (mode === 'light') {
      // 대량 데이터/통계 가시화 시 필요한 최소한의 구조적 바인딩만 수집
      queryOptions.select = {
        id: true,
        categoryId: true,
        date: true,
        session: true,
        recordType: true,
        clientId: true,
        participantUserId: true,
        partnerId: true,
        headCount: true,
        freeMaleCount: true,
        freeFemaleCount: true,
        paidMaleCount: true,
        paidFemaleCount: true,
        isPaid: true,
        note: true,
        client: {
          select: {
            id: true,
            clientNumber: true,
            name: true,
          },
        },
        category: {
          select: {
            id: true,
            name: true,
          },
        },
      };
    } else {
      // 기존 하위 호환성을 100% 충족하는 Full Include
      queryOptions.include = {
        client: {
          select: {
            id: true,
            clientNumber: true,
            name: true,
            profile: { select: { gender: true, birthDate: true } },
          },
        },
        partner: { select: { id: true, name: true } },
        participant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true, path: true } },
        createdBy: { select: { id: true, name: true } },
      };
    }

    const records = await prisma.performanceRecord.findMany(queryOptions as never);
    res.json(records);
  } catch (err) { next(err); }
});

// ── 단건 등록 (recordType으로 분기) ──────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const recordType = req.body?.recordType;
    if (!recordType) { res.status(400).json({ error: 'recordType이 필요합니다.' }); return; }

    let data: PerformancePayload;
    switch (recordType) {
      case 'INDIVIDUAL':
      case 'ATTENDANCE':
        data = IndividualSchema.parse(req.body);
        break;
      case 'AGGREGATE':
        data = AggregateSchema.parse(req.body);
        break;
      case 'PARTNER':
        data = PartnerSchema.parse(req.body);
        break;
      case 'STAFF':
        data = StaffSchema.parse(req.body);
        break;
      default:
        res.status(400).json({ error: `알 수 없는 recordType: ${recordType}` });
        return;
    }

    await assertValidCategory(r, data.categoryId, recordType, data.date);

    // ATTENDANCE는 명단(ProgramEnrollment)에 등록된 이용자만 허용
    if (recordType === 'ATTENDANCE') {
      const pData = data as PerformanceRecordInput;
      const enrolled = await prisma.programEnrollment.findUnique({
        where: { categoryId_clientId: { categoryId: data.categoryId, clientId: pData.clientId! } },
      });
      if (!enrolled) {
        res.status(400).json({ error: '명단에 등록되지 않은 이용자입니다.' });
        return;
      }
    }

    const pData = data as PerformanceRecordInput;
    const created = await prisma.performanceRecord.create({
      data: {
        organizationId: r.organizationId,
        categoryId: pData.categoryId!,
        date: new Date(pData.date!),
        session: pData.session!,
        recordType: pData.recordType! as "INDIVIDUAL" | "ATTENDANCE" | "AGGREGATE" | "PARTNER" | "STAFF",
        clientId: pData.clientId ?? null,
        participantUserId: pData.participantUserId ?? null,
        partnerId: pData.partnerId ?? null,
        headCount: pData.headCount ?? null,
        freeMaleCount: pData.freeMaleCount ?? null,
        freeFemaleCount: pData.freeFemaleCount ?? null,
        paidMaleCount: pData.paidMaleCount ?? null,
        paidFemaleCount: pData.paidFemaleCount ?? null,
        extraValues: (pData.extraValues as never) ?? null, // json compatibility via typed bypass
        isPaid: pData.isPaid ?? null,
        note: pData.note ?? null,
        createdById: r.uid,
      },
    });

    res.status(201).json(created);
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    if (isPrismaError(err) && err.code === 'P2002') {
      sendUniqueError(res, req.body?.recordType ?? '');
      return;
    }
    next(err);
  }
});

// ── 일괄 등록 (출석부 ATTENDANCE / 직원 STAFF) ───────────────────
router.post('/bulk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkAttendanceSchema.parse(req.body);
    await assertValidCategory(r, data.categoryId, data.recordType, data.date);

    // ATTENDANCE: 명단에 등록된 이용자만 허용. STAFF: 모든 직원 허용.
    let validEntries = data.entries;
    if (data.recordType === 'ATTENDANCE') {
      const enrolled = await prisma.programEnrollment.findMany({
        where: { categoryId: data.categoryId },
        select: { clientId: true },
      });
      const enrolledSet = new Set(enrolled.map((e) => e.clientId));
      validEntries = data.entries.filter((e) => e.clientId && enrolledSet.has(e.clientId));
    }

    const records = validEntries.map((e) => ({
      organizationId: r.organizationId!,
      categoryId: data.categoryId,
      date: new Date(data.date),
      session: data.session,
      recordType: data.recordType,
      clientId: data.recordType === 'ATTENDANCE' ? e.clientId! : null,
      participantUserId: data.recordType === 'STAFF' ? e.participantUserId! : null,
      isPaid: e.isPaid ?? null,
      createdById: r.uid,
    }));

    const result = await prisma.performanceRecord.createMany({
      data: records,
      skipDuplicates: true,
    });

    res.status(201).json({
      added: result.count,
      requested: data.entries.length,
      skipped: data.entries.length - validEntries.length,
    });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 (대량 집계 AGGREGATE) ──────────────────────────────
// 행마다 (사업, 날짜, 회차, 4칸, 메모)가 다를 수 있음. 한 행이라도 실패하면 전체 롤백.
router.post('/bulk-aggregate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkAggregateSchema.parse(req.body);

    const uniqueIds = Array.from(new Set(data.rows.map((row) => row.categoryId)));
    const categories = await prisma.category.findMany({
      where: { id: { in: uniqueIds }, organizationId: r.organizationId },
      select: { id: true, name: true, isLeaf: true, assignedUserIds: true, assignedTeamIds: true, fiscalYear: true },
    });
    const categoryMap = new Map(categories.map((c) => [c.id, c]));

    // instructor 권한 체크용 teamId (미들웨어 캐싱을 통해 DB 추가 조회 제거)
    const instructorTeamId = r.role === 'instructor' ? r.teamId : null;

    const errors: Array<{ index: number; message: string }> = [];
    data.rows.forEach((row, i) => {
      const category = categoryMap.get(row.categoryId);
      if (!category) {
        errors.push({ index: i, message: `${i + 1}행: 사업을 찾을 수 없습니다.` });
        return;
      }
      if (!category.isLeaf) {
        errors.push({ index: i, message: `${i + 1}행: 실적은 사업 단위(leaf)에만 입력할 수 있습니다. (${category.name})` });
        return;
      }
      if (r.role === 'instructor') {
        const isPersonalAssignee = category.assignedUserIds.includes(r.uid);
        const isUnassigned = category.assignedUserIds.length === 0 && category.assignedTeamIds.length === 0;
        if (!isPersonalAssignee && !isUnassigned) {
          if (!instructorTeamId || !category.assignedTeamIds.includes(instructorTeamId)) {
            errors.push({ index: i, message: `${i + 1}행: 담당 사업이 아닙니다. (${category.name})` });
            return;
          }
        }
      }
      const fy = fiscalYearOf(new Date(row.date + 'T00:00:00Z'));
      if (category.fiscalYear !== fy) {
        errors.push({ index: i, message: `${i + 1}행: 사업이 ${category.fiscalYear}년도용이라 ${fy}년도 일자(${row.date})로는 입력할 수 없습니다.` });
        return;
      }
      const sum = row.freeMaleCount + row.freeFemaleCount + row.paidMaleCount + row.paidFemaleCount;
      if (sum === 0 && !row.note?.trim()) {
        errors.push({ index: i, message: `${i + 1}행: 인원(4칸 중 하나) 또는 메모는 최소 하나 입력해야 합니다.` });
        return;
      }

    });

    if (errors.length > 0) {
      // ApiError가 body.error만 보관하므로 첫 행 메시지를 합쳐서 전달
      res.status(400).json({ error: errors[0]!.message, errors });
      return;
    }

    const records = data.rows.map((row) => ({
      organizationId: r.organizationId!,
      categoryId: row.categoryId,
      date: new Date(row.date),
      session: row.session,
      recordType: 'AGGREGATE' as const,
      freeMaleCount: row.freeMaleCount,
      freeFemaleCount: row.freeFemaleCount,
      paidMaleCount: row.paidMaleCount,
      paidFemaleCount: row.paidFemaleCount,
      extraValues: row.extraValues ?? undefined,
      note: row.note?.trim() || null,
      createdById: r.uid,
    }));

    const result = await prisma.performanceRecord.createMany({ data: records });
    res.status(201).json({ added: result.count, requested: data.rows.length });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 수정 (note·isPaid·session 정도만) ────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.performanceRecord.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '실적을 찾을 수 없습니다.' });
      return;
    }

    if (!canEditRecord(existing, r)) {
      res.status(403).json({ error: '본인이 작성한 실적만 수정할 수 있습니다.' });
      return;
    }

    const PatchSchema = z.object({
      session: z.number().int().min(1).optional(),
      isPaid: z.boolean().nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
      headCount: z.number().int().min(1).optional(),
      freeMaleCount: z.number().int().min(0).optional(),
      freeFemaleCount: z.number().int().min(0).optional(),
      paidMaleCount: z.number().int().min(0).optional(),
      paidFemaleCount: z.number().int().min(0).optional(),
      extraValues: z.record(z.union([z.string(), z.number()])).optional(),
    });
    const data = PatchSchema.parse(req.body);

    const updated = await prisma.performanceRecord.update({ where: { id }, data });
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 삭제 ────────────────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.performanceRecord.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '실적을 찾을 수 없습니다.' });
      return;
    }
    if (!canEditRecord(existing, r)) {
      res.status(403).json({ error: '본인이 작성한 실적만 삭제할 수 있습니다.' });
      return;
    }

    await prisma.performanceRecord.delete({ where: { id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
