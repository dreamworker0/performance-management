import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';
import {
  getPerformanceRecordsList,
  createPerformanceRecordSingle,
  createBulkAttendance,
  updatePerformanceRecord,
  deletePerformanceRecord,
  bulkCreateAggregate,
  bulkCreateIndividual,
  bulkCreatePartner,
  type BulkContext,
} from '../services/performanceRecordService.js';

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

// 개별(INDIVIDUAL) 일괄 등록: 행마다 사업·날짜·이용자가 다르다.
const BulkIndividualSchema = z.object({
  rows: z.array(
    z.object({
      categoryId: z.string(),
      date: DateStr,
      session: z.number().int().min(1).default(1),
      clientNumber: z.string().trim().optional(),
      clientName: z.string().trim().optional(),
      clientBirthDate: z.string().trim().optional(),
      isPaid: z.boolean().nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
    }).refine((v) => !!v.clientNumber || !!v.clientName, {
      message: '이용자번호 또는 이름 중 하나는 필요합니다.',
    }),
  ).min(1).max(500),
});

// 단체(PARTNER) 일괄 등록: 행마다 사업·날짜·단체명·인원수가 다르다.
const BulkPartnerSchema = z.object({
  rows: z.array(
    z.object({
      categoryId: z.string(),
      date: DateStr,
      session: z.number().int().min(1).default(1),
      partnerName: z.string().trim().min(1),
      headCount: z.number().int().min(1),
      isPaid: z.boolean().nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
    }),
  ).min(1).max(500),
});

// ── 목록 조회 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { categoryId, recordType, from, to, mode, limit, offset } = req.query as Record<string, string | undefined>;

    const records = await getPerformanceRecordsList(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      { categoryId, recordType, from, to, mode, limit, offset }
    );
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

    let parsedBody: PerformancePayload;
    switch (recordType) {
      case 'INDIVIDUAL':
      case 'ATTENDANCE':
        parsedBody = IndividualSchema.parse(req.body);
        break;
      case 'AGGREGATE':
        parsedBody = AggregateSchema.parse(req.body);
        break;
      case 'PARTNER':
        parsedBody = PartnerSchema.parse(req.body);
        break;
      case 'STAFF':
        parsedBody = StaffSchema.parse(req.body);
        break;
      default:
        res.status(400).json({ error: `알 수 없는 recordType: ${recordType}` });
        return;
    }

    const created = await createPerformanceRecordSingle(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      parsedBody
    );

    res.status(201).json(created);
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 (출석부 ATTENDANCE / 직원 STAFF) ───────────────────
router.post('/bulk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkAttendanceSchema.parse(req.body);
    const result = await createBulkAttendance(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      data
    );

    res.status(201).json(result);
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 (대량 집계 AGGREGATE) ──────────────────────────────
router.post('/bulk-aggregate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkAggregateSchema.parse(req.body);
    const ctx: BulkContext = { organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId };
    const result = await bulkCreateAggregate(ctx, data.rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    res.status(201).json({ added: result.added, requested: result.requested });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 (개별 INDIVIDUAL) ──────────────────────────────────
router.post('/bulk-individual', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkIndividualSchema.parse(req.body);
    const ctx: BulkContext = { organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId };
    const result = await bulkCreateIndividual(ctx, data.rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    res.status(201).json({ added: result.added, requested: result.requested });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 (단체 PARTNER) ─────────────────────────────────────
router.post('/bulk-partner', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkPartnerSchema.parse(req.body);
    const ctx: BulkContext = { organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId };
    const result = await bulkCreatePartner(ctx, data.rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    res.status(201).json({ added: result.added, requested: result.requested });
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

    const updated = await updatePerformanceRecord(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      req.params.id as string,
      data
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 삭제 ────────────────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    await deletePerformanceRecord(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      req.params.id as string
    );
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
