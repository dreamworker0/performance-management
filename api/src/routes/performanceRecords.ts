import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requirePagePermission, type AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';
import { DateParam, blankToUndefined } from '../lib/dateParam.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import { recordPerformanceChange, describeBulkPatch } from '../services/performanceChangeLogService.js';
import { parseBulkRows, readRowOffset } from '../lib/bulkRows.js';
import { findNameCandidates } from '../services/clientNameCandidateService.js';
import {
  getPerformanceRecordsList,
  getPerformanceRecordsForExport,
  getPerformanceRecordCounts,
  createPerformanceRecordSingle,
  createBulkAttendance,
  updatePerformanceRecord,
  deletePerformanceRecord,
  bulkDeletePerformanceRecords,
  bulkUpdatePerformanceRecords,
  bulkCreateAggregate,
  bulkCreateIndividual,
  bulkCreatePartner,
  type BulkContext,
} from '../services/performanceRecordService.js';

const router = Router();

// 실적 화면(records) 권한을 서버에서 집행한다. level 생략 시 GET은 read, 나머지
// 메서드는 write를 요구한다 — 라우터 전체에 걸어 새 핸들러가 게이트를 빠뜨릴 수 없게 한다.
// employee·instructor는 records:write가 기본이라 그대로 통과하고,
// dashboard만 가진 nutritionist가 기관 전체 실적에 닿던 경로가 닫힌다.
router.use(requirePagePermission('records'));

// ── Zod 스키마 (유형별 분기) ────────────────────────────────────
const DateStr = DateParam;

const RECORD_TYPES = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'] as const;

// 목록 조회 쿼리 — 검증 없이 넘기면 잘못된 날짜·유형·숫자가 그대로 Prisma에 닿아 500이 된다.
// categoryId·mode는 값이 틀려도 결과가 비거나 무시될 뿐이라 형식만 본다.
const ListQuerySchema = z.object({
  categoryId: z.string().optional(),
  clientId: z.string().optional(),
  mode: z.string().optional(),
  recordType: z.preprocess(blankToUndefined, z.enum(RECORD_TYPES).optional()),
  from: z.preprocess(blankToUndefined, DateStr.optional()),
  to: z.preprocess(blankToUndefined, DateStr.optional()),
  limit: z.preprocess(blankToUndefined, z.string().regex(/^\d+$/, '숫자여야 합니다.').optional()),
  offset: z.preprocess(blankToUndefined, z.string().regex(/^\d+$/, '숫자여야 합니다.').optional()),
  // 목록이 1000건에서 잘리므로 검색은 화면이 아니라 DB가 한다.
  search: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  // "내 실적" 화면 — 요청한 사람이 입력한 것만. 값은 '1'뿐이다(남의 uid를 받는 통로가 아니다).
  mine: z.preprocess(blankToUndefined, z.enum(['1']).optional()),
  // 유료/무료 미지정만 — 값은 'unset'뿐이다.
  paid: z.preprocess(blankToUndefined, z.enum(['unset']).optional()),
});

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
  freeUnknownCount: z.number().int().min(0).default(0),
  paidUnknownCount: z.number().int().min(0).default(0),
  extraValues: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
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

// 직원교육 칸(2026-12 요청) — 기관이 교육 시간을 합산해 평가에 낸다.
// 새 열을 만들지 않고 실적의 extraValues 에 고정 키로 담는다(DB 구조 그대로).
// 키 이름은 화면(src/types/performance.ts STAFF_EDU_KEYS)과 같다.
const EduHoursSchema = z.number().positive('교육 시간은 0보다 커야 합니다.').max(24, '교육 시간은 24시간 이하여야 합니다.');
const EduTopicSchema = z.string().trim().min(1).max(50, '교육 구분은 50자 이하여야 합니다.');
const StaffEduExtrasSchema = z.object({
  eduHours: EduHoursSchema.optional(),
  eduTopic: EduTopicSchema.optional(),
}).strict();

// 수정(PATCH)은 extraValues 를 통째로 받는다 — 교육 키가 들어 있으면 같은 규칙으로 본다.
function checkEduExtras(v: Record<string, string | number>, ctx: z.RefinementCtx) {
  for (const [key, schema] of [['eduHours', EduHoursSchema], ['eduTopic', EduTopicSchema]] as const) {
    if (!(key in v)) continue;
    const r = schema.safeParse(v[key]);
    if (!r.success) ctx.addIssue({ code: 'custom', path: [key], message: r.error.issues[0]?.message ?? '값이 올바르지 않습니다.' });
  }
}

const StaffSchema = z.object({
  recordType: z.literal('STAFF'),
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  participantUserId: z.string(),
  note: z.string().trim().max(500).nullable().optional(),
  extraValues: StaffEduExtrasSchema.optional(),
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
      // 활동 — 개별 입력(IndividualSchema)과 같은 규칙
      note: z.string().trim().max(500).nullable().optional(),
      // 직원교육 시간·구분 — STAFF 에서만 화면이 보낸다
      extraValues: StaffEduExtrasSchema.optional(),
    })
  ).min(1).max(500),
});

type IndividualData = z.infer<typeof IndividualSchema>;
type AggregateData = z.infer<typeof AggregateSchema>;
type PartnerData = z.infer<typeof PartnerSchema>;
type StaffData = z.infer<typeof StaffSchema>;
type PerformancePayload = IndividualData | AggregateData | PartnerData | StaffData;

// 한 요청에 받는 행 수 상한. 프론트(BULK_ROW_CHUNK_SIZE)는 이 값 이하로 잘라 보낸다.
const BULK_ROWS_MAX = 500;

// 대량 집계(AGGREGATE) 일괄 등록: 행마다 사업·날짜·4칸이 다르다.
const BulkAggregateRowSchema = z.object({
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  freeMaleCount: z.number().int().min(0).default(0),
  freeFemaleCount: z.number().int().min(0).default(0),
  paidMaleCount: z.number().int().min(0).default(0),
  paidFemaleCount: z.number().int().min(0).default(0),
  freeUnknownCount: z.number().int().min(0).default(0),
  paidUnknownCount: z.number().int().min(0).default(0),
  extraValues: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

// 개별(INDIVIDUAL) 일괄 등록: 행마다 사업·날짜·이용자가 다르다.
const BulkIndividualRowSchema = z.object({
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
});

// 단체(PARTNER) 일괄 등록: 행마다 사업·날짜·단체명·인원수가 다르다.
const BulkPartnerRowSchema = z.object({
  categoryId: z.string(),
  date: DateStr,
  session: z.number().int().min(1).default(1),
  // 화면에서 고르면 id, 엑셀에서 오면 이름. 단체명은 유형별로만 유일해서 이름만으로는
  // 못 가리는 경우가 있다(같은 이름, 다른 유형).
  partnerId: z.string().trim().min(1).optional(),
  partnerName: z.string().trim().min(1).optional(),
  headCount: z.number().int().min(1),
  isPaid: z.boolean().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
}).refine((v) => !!v.partnerId || !!v.partnerName, {
  message: '단체를 고르거나 단체명을 적어주세요.',
});

// 일괄 삭제: 화면에서 체크한 실적 id 묶음.
// 상한은 한 화면에 뜨는 최대 건수(목록 take 1000)와 맞춘다 — 전체 선택 후 삭제가 막히면 안 된다.
const BulkDeleteSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, '삭제할 실적을 선택해주세요.').max(1000),
});

// 일괄 수정: 체크한 실적에 같은 값을 덮어쓴다. 보낸 항목만 바뀐다.
// 대상(이용자·단체·직원)·유형·사업은 받지 않는다 — 단건 수정에서만 옮긴다.
const BulkUpdateSchema = z.object({
  ids: z.array(z.string().min(1)).min(1, '수정할 실적을 선택해주세요.').max(1000),
  // 비어 있는지는 핸들러에서 본다 — ZodError 는 화면에 "입력값이 올바르지 않습니다."로만 닿는다.
  patch: z.object({
    date: DateStr.optional(),
    session: z.number().int().min(1).optional(),
    isPaid: z.boolean().nullable().optional(),
    note: z.string().trim().max(500).nullable().optional(),
  }),
});

// ── 목록 조회 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const query = ListQuerySchema.parse(req.query);

    const records = await getPerformanceRecordsList(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      query
    );
    res.json(records);
  } catch (err) { next(err); }
});

// ── 유형별 건수 ─────────────────────────────────────────────────
// 목록과 같은 조건으로 세지만 1000건 상한이 없다. 화면의 유형 탭 뱃지가 쓴다.
const CountsQuerySchema = z.object({
  categoryId: z.string().optional(),
  clientId: z.string().optional(),
  from: z.preprocess(blankToUndefined, DateStr.optional()),
  to: z.preprocess(blankToUndefined, DateStr.optional()),
  search: z.preprocess(blankToUndefined, z.string().trim().max(100).optional()),
  paid: z.preprocess(blankToUndefined, z.enum(['unset']).optional()),
});

router.get('/counts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const query = CountsQuerySchema.parse(req.query);
    res.json(await getPerformanceRecordCounts(r.organizationId, r.role, r.uid, r.teamId, query));
  } catch (err) { next(err); }
});

// ── 내보내기 ────────────────────────────────────────────────────
// 목록 조회(GET /)와 데이터는 같지만 **사유를 받고 감사 로그를 남긴다**.
//
// 실적 엑셀에는 이용자 이름·이용자번호가 줄줄이 들어간다. 이용자 개인정보 내보내기는
// 진작 기록하고 있었는데(CLIENT_PII_EXPORT) 실적 쪽은 아무 기록이 없었다.
// 사유를 서버에서 받는 이유: 화면에서만 물으면 요청을 직접 부르는 것으로 건너뛸 수 있다.
const ExportSchema = z.object({
  from: DateStr,
  to: DateStr,
  clientId: z.string().optional(),
  categoryId: z.string().optional(),
  // 통계 화면에서 체크한 분류(부서·사업). 서버가 하위 세부사업으로 펼친다.
  categoryIds: z.array(z.string().min(1)).max(500).optional(),
  recordType: z.preprocess(blankToUndefined, z.enum(RECORD_TYPES).optional()),
  reason: z.string().trim().min(2, '내보내는 사유를 적어주세요.').max(200),
});

router.post('/export', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { reason, ...query } = ExportSchema.parse(req.body);
    const records = await getPerformanceRecordsForExport(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      query,
    );

    // 본 작업(조회)이 끝난 뒤에 남긴다. 기록 실패는 내보내기를 막지 않는다.
    // metadata 에 PII 원문은 넣지 않는다 — 누구 것을 몇 건, 왜 내보냈는지까지만.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.PERFORMANCE_EXPORT,
      actorUid: r.uid,
      targetType: 'PerformanceRecord',
      targetCount: records.length,
      metadata: {
        reason,
        from: query.from,
        to: query.to,
        scope: query.clientId ? 'client' : query.categoryId || query.categoryIds?.length ? 'category' : 'all',
        ...(query.clientId ? { clientId: query.clientId } : {}),
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
        ...(query.categoryIds?.length ? { categoryIds: query.categoryIds } : {}),
      },
    });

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

    // 실적 변경 이력 — 기록 실패는 응답을 막지 않는다(performanceChangeLogService).
    await recordPerformanceChange({
      organizationId: r.organizationId,
      action: 'CREATE',
      source: 'single',
      actorUid: r.uid,
      record: created,
    });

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

    await recordPerformanceChange({
      organizationId: r.organizationId,
      action: 'CREATE',
      source: 'bulk-attendance',
      actorUid: r.uid,
      recordCount: result.added,
      categoryId: data.categoryId,
    });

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

    const rows = parseBulkRows(BulkAggregateRowSchema, req.body, { max: BULK_ROWS_MAX });
    const ctx: BulkContext = {
      organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId,
      rowOffset: readRowOffset(req.body),
    };
    const result = await bulkCreateAggregate(ctx, rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    await recordPerformanceChange({
      organizationId: r.organizationId, action: 'CREATE', source: 'bulk-aggregate', actorUid: r.uid,
      recordCount: result.added,
    });
    res.status(201).json({ added: result.added, requested: result.requested, skipped: result.skipped });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 등록 전 동명이인 후보 조회 ──────────────────────────────
// 엑셀의 이름이 여러 이용자와 맞거나 끝글자(A·B·숫자)만 다를 때, 화면이 "같은 사람인가요?"를
// 묻는 데 쓴다. 고르는 것은 사람이고, 고른 결과는 이용자번호로 bulk-individual에 보낸다.
const NameCandidatesSchema = z.object({
  names: z.array(z.string().trim().min(1).max(50)).min(1).max(1000),
});

router.post('/bulk-individual/name-candidates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const parsed = NameCandidatesSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: '이름 목록이 올바르지 않습니다.' }); return; }
    const results = await findNameCandidates(r.organizationId, parsed.data.names);
    res.json({ results });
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

    const rows = parseBulkRows(BulkIndividualRowSchema, req.body, { max: BULK_ROWS_MAX });
    const ctx: BulkContext = {
      organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId,
      rowOffset: readRowOffset(req.body),
    };
    const result = await bulkCreateIndividual(ctx, rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    await recordPerformanceChange({
      organizationId: r.organizationId, action: 'CREATE', source: 'bulk-individual', actorUid: r.uid,
      recordCount: result.added,
    });
    res.status(201).json({ added: result.added, requested: result.requested, skipped: result.skipped });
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

    const rows = parseBulkRows(BulkPartnerRowSchema, req.body, { max: BULK_ROWS_MAX });
    const ctx: BulkContext = {
      organizationId: r.organizationId, role: r.role, uid: r.uid, teamId: r.teamId,
      rowOffset: readRowOffset(req.body),
    };
    const result = await bulkCreatePartner(ctx, rows);
    if (!result.ok) {
      res.status(400).json({ error: result.errors[0]!.message, errors: result.errors });
      return;
    }
    await recordPerformanceChange({
      organizationId: r.organizationId, action: 'CREATE', source: 'bulk-partner', actorUid: r.uid,
      recordCount: result.added,
    });
    res.status(201).json({ added: result.added, requested: result.requested, skipped: result.skipped });
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 삭제 ───────────────────────────────────────────────────
// 체크한 실적을 한 번에 지운다. 권한은 건마다 단건 삭제와 동일하게 보고,
// 막힌 건은 전체를 되돌리는 대신 사유와 함께 돌려준다.
router.post('/bulk-delete', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { ids } = BulkDeleteSchema.parse(req.body);
    const result = await bulkDeletePerformanceRecords(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      ids,
    );

    // 되돌리기 어려운 행위 — 누가 언제 몇 건을 지웠는지 남긴다.
    // 본 작업이 성공한 뒤에 기록하고, 기록 실패는 응답을 막지 않는다(auditLogService).
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.PERFORMANCE_BULK_DELETE,
      actorUid: r.uid,
      targetType: 'PerformanceRecord',
      targetCount: result.deleted,
      metadata: { requested: result.requested, skipped: result.skipped.length },
    });
    // 같은 행위를 실적 변경 이력에도 남긴다 — 탭 하나만 봐도 삭제가 빠지지 않게.
    await recordPerformanceChange({
      organizationId: r.organizationId,
      action: 'DELETE',
      source: 'bulk-delete',
      actorUid: r.uid,
      recordCount: result.deleted,
    });

    res.json(result);
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 일괄 수정 ───────────────────────────────────────────────────
// 체크한 실적의 날짜·회차·유료무료·메모를 한 번에 고친다. 권한은 건마다 단건 수정과
// 동일하게 보고, 막힌 건은 전체를 되돌리는 대신 사유와 함께 돌려준다.
router.post('/bulk-update', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { ids, patch } = BulkUpdateSchema.parse(req.body);
    if (Object.keys(patch).length === 0) {
      res.status(400).json({ error: '바꿀 항목을 하나 이상 지정해주세요.' });
      return;
    }

    const result = await bulkUpdatePerformanceRecords(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      ids,
      patch,
    );

    await recordPerformanceChange({
      organizationId: r.organizationId,
      action: 'UPDATE',
      source: 'bulk-update',
      actorUid: r.uid,
      recordCount: result.updated,
      changes: describeBulkPatch(patch),
    });

    res.json(result);
  } catch (err) {
    if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
    next(err);
  }
});

// ── 수정 ────────────────────────────────────────────────────────
// 날짜·사업까지 고친다. 대상(이용자·단체·직원)과 유형은 바꾸지 않는다 —
// 그건 다른 실적이므로 삭제 후 다시 등록하는 쪽이 이력이 정확하다.
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const PatchSchema = z.object({
      categoryId: z.string().min(1).optional(),
      date: DateStr.optional(),
      session: z.number().int().min(1).optional(),
      isPaid: z.boolean().nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
      headCount: z.number().int().min(1).optional(),
      freeMaleCount: z.number().int().min(0).optional(),
      freeFemaleCount: z.number().int().min(0).optional(),
      paidMaleCount: z.number().int().min(0).optional(),
      paidFemaleCount: z.number().int().min(0).optional(),
      freeUnknownCount: z.number().int().min(0).optional(),
      paidUnknownCount: z.number().int().min(0).optional(),
      extraValues: z.record(z.string(), z.union([z.string(), z.number()])).superRefine(checkEduExtras).optional(),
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
