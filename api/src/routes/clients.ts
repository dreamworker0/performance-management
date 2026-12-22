import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { requireAdmin, requireRole, requirePagePermission, requireAnyPagePermission } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import { canSeeFullContact } from '../lib/mask.js';
import { parseBulkRows } from '../lib/bulkRows.js';
import {
  previewBulkClients,
  bulkUpsertClients,
  getClientsList,
  getClientsRosterLite,
  exportClients,
  getClientDetail,
  checkClientDuplicate,
  createClientSingle,
  updateClientName,
  deleteClientSingle,
  bulkCloseClients,
  bulkDeleteClients,
  closeClient,
  reactivateClient,
  upsertClientProfile
} from '../services/clientService.js';
import type { ClientListFilters } from '../services/clientService.js';
import { AGE_BAND_VALUES, AGE_FILTER_NONE, type AgeBand } from '../lib/ageBand.js';
import { birthDateIssue } from '../lib/clientMatch.js';
import { isMaskedPhone } from '../lib/mask.js';
import { findDuplicateGroups, planMerge, mergeClients } from '../services/clientMergeService.js';

const router = Router();

// ── 생년월일 입력 칸 ─────────────────────────────────────────────
// 모양만 보던 정규식(/^\d{4}-\d{2}-\d{2}$/)으로는 "0000-00-00"이 통과해 Prisma까지
// 갔고, Invalid Date가 쿼리 검증에서 던져 500이 됐다(2026-09-09 Sentry
// PERFORMANCE-MANAGEMENT-API-9 / -A). 판정과 문구는 lib/clientMatch.ts의
// birthDateIssue 한 곳에 둔다 — 프로필 저장·중복 확인·일괄 등록이 같은 기준을 쓴다.
const BirthDateField = z
  .string()
  .superRefine((value, ctx) => {
    const issue = birthDateIssue(value);
    if (issue) ctx.addIssue({ code: z.ZodIssueCode.custom, message: issue });
  })
  .nullable()
  .optional();

// ── 팀장/강사 이용자 스코프 헬퍼 ─────────────────────────────────
// "담당(팀) 사업에 실적 또는 명단으로 연결된 이용자"만 보이도록 좁힌다.
// 실적·명단은 leaf 사업에만 연결되므로 scopeCategoriesForRole가 돌려주는
// id 집합(leaf+조상)을 그대로 categoryId 필터로 써도 조상은 매칭되지 않아 정확하다.
// admin/superAdmin 등 전체 허용 역할은 null을 반환한다(필터 미적용).



// 목록·명단 응답은 관리자가 아니면 연락처를 가린다(010-****-5678, lib/mask.ts).
// 그 값이 화면이나 내려받은 엑셀을 거쳐 그대로 돌아오면 원문을 덮어쓰므로 저장 경로에서 거부한다.
const PhoneField = z
  .string()
  .trim()
  .max(20)
  .refine((v) => !isMaskedPhone(v), { message: '가려진 연락처(*)는 저장할 수 없습니다. 연락처를 다시 입력해주세요.' })
  .nullable()
  .optional();

const ClientCreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  clientNumber: z.string().trim().min(1).max(20).optional(), // 미지정 시 자동 생성
});

const ClientUpdateSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
});

const ProfileSchema = z.object({
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  birthDate: BirthDateField,
  phone: PhoneField,
  address: z.string().trim().max(200).nullable().optional(),
  adminDistrictId: z.string().nullable().optional(),
  // 행정동 이름 직접 지정. 마스터에 같은 이름이 없으면 자동 생성 후 그 ID로 저장.
  // adminDistrictName이 제공되면 adminDistrictId보다 우선한다.
  adminDistrictName: z.string().trim().max(40).nullable().optional(),
  incomeBracketId: z.string().nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  // 기관별 커스텀 필드 값. 정의(Organization.clientExtraFieldsDef)와 대조해 정규화.
  // null/빈 객체로 보내면 전체 비움.
  extraValues: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).nullable().optional(),
});

const CloseSchema = z.object({
  closureReason: z.string().trim().max(200),
});

const BulkRowSchema = z.object({
  name: z.string().trim().min(1).max(50),
  clientId: z.string().trim().max(40).optional(),
  clientNumber: z.string().trim().min(1).max(20).optional(),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  birthDate: BirthDateField,
  phone: PhoneField,
  address: z.string().trim().max(200).nullable().optional(),
  adminDistrictName: z.string().trim().max(50).nullable().optional(),
  incomeBracketName: z.string().trim().max(50).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  extraValues: z.record(z.string(), z.union([z.string(), z.number(), z.null()])).nullable().optional(),
  action: z.enum(['create', 'skip', 'updateExisting']).optional(),
  existingClientId: z.string().optional(),
});

// 일괄 종결·삭제 — 화면에서 체크한 이용자 ID 목록
const BulkIdsSchema = z.object({
  ids: z.array(z.string().trim().min(1)).min(1).max(200),
});
const BulkCloseSchema = BulkIdsSchema.extend({
  closureReason: z.string().trim().max(200),
});

const BulkPreviewRowSchema = BulkRowSchema.omit({ action: true, existingClientId: true });

// 일괄 요청 한 번에 받는 행 수 상한 — 프론트(BULK_CHUNK_SIZE)는 이 값 이하로 잘라 보낸다.
const BULK_ROWS_MAX = 500;

const CheckDuplicateSchema = z.object({
  name: z.string().trim().min(1).max(50),
  birthDate: BirthDateField,
  phone: z.string().trim().max(20).nullable().optional(),
});

// 목록 쿼리 검증 — 예전에는 parseInt 결과를 그대로 넘겨 limit에 상한이 없었고,
// 잘못된 값은 NaN으로 조용히 무시됐다. 상한은 performance-records와 같은 1000.
const CLIENT_LIST_LIMIT_MAX = 1000;
const ListQuerySchema = z.object({
  status: z.enum(['active', 'closed']).optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).optional(),
  // 항목별 필터는 기존 계약대로 "형식이 어긋나면 조용히 무시하고 전체를 돌려준다".
  // 화면에서 조합해 보내는 값이라 오타 하나로 목록이 통째로 400이 되는 편이 나쁘다.
  adminDistrictId: z.string().min(1).optional().catch(undefined),
  incomeBracketId: z.string().min(1).optional().catch(undefined),
  gender: z.enum(['male', 'female', 'other']).optional().catch(undefined),
  // 'none' = 생년월일 없음. 연령대와 같은 칸에서 고르므로 같은 파라미터로 받는다.
  ageBand: z
    .union([z.enum(AGE_BAND_VALUES as [AgeBand, ...AgeBand[]]), z.literal(AGE_FILTER_NONE)])
    .optional()
    .catch(undefined),
});

// ── 이용자 목록 ──────────────────────────────────────────────────
// 조회는 이용자 화면 또는 실적 입력 화면(이용자 검색) 권한 중 하나면 허용
router.get('/', requireAnyPagePermission(['clients', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const q = ListQuerySchema.parse(req.query);
    const limit = q.limit === undefined ? undefined : Math.min(q.limit, CLIENT_LIST_LIMIT_MAX);

    const filters: ClientListFilters = {
      ...(q.adminDistrictId ? { adminDistrictId: q.adminDistrictId } : {}),
      ...(q.incomeBracketId ? { incomeBracketId: q.incomeBracketId } : {}),
      ...(q.gender ? { gender: q.gender } : {}),
      ...(q.ageBand ? { ageBand: q.ageBand } : {}),
    };

    const result = await getClientsList(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      q.status,
      q.search,
      q.page,
      limit,
      filters
    );
    res.json(result);
  } catch (err) { next(err); }
});

// ── 명단 맞춤용 가벼운 목록 (명단 일괄 등록) ──────────────────────
// /:id 보다 먼저 정의해야 한다 — 뒤에 두면 'roster-lite' 가 id 로 잡힌다.
// 권한은 공용 목록과 같다(지금까지 이 화면이 공용 목록을 불렀다).
const RosterLiteQuerySchema = z.object({ status: z.enum(['active', 'closed']).optional() });
router.get('/roster-lite', requireAnyPagePermission(['clients', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const q = RosterLiteQuerySchema.parse(req.query);
    res.json(await getClientsRosterLite(r.organizationId, r.role, r.uid, r.teamId, q.status));
  } catch (err) { next(err); }
});

// ── 이용자 내보내기 (일괄 등록 "현재 데이터 포함" 다운로드용) ─────
// 목록과 달리 연락처·주소·비고를 복호화해 최대 1만 건을 한 번에 내려준다.
// records 권한으로도 통과되던 탓에 담당 스코프가 없는 employee가 기관 전체
// 이용자의 PII를 받아갈 수 있었다(teamScopedClientIds는 instructor·teamLeader만
// 좁힌다). 내보내기만 이용자 화면 권한으로 좁힌다 — 실적 입력용 이용자 검색은
// 위의 목록·상세 경로가 그대로 담당한다.
router.get('/export', requirePagePermission('clients', 'read'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const status = req.query.status as 'active' | 'closed' | undefined;

    const result = await exportClients(
      r.organizationId,
      r.role,
      r.uid,
      r.teamId,
      status
    );

    // 복호화된 연락처·주소가 한 번에 최대 1만 건 밖으로 나가는 경로다.
    // 개인정보가 어디로 갔는지 사후에 물을 수 있어야 한다 — 누가 언제 몇 건인지 남긴다.
    // 내보낸 값 자체는 남기지 않는다: 감사 로그가 두 번째 사본이 되면 안 된다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_PII_EXPORT,
      actorUid: r.uid,
      targetType: 'Client',
      targetCount: Array.isArray(result) ? result.length : null,
      metadata: { status: status ?? 'all', role: r.role },
    });

    res.json(result);
  } catch (err) { next(err); }
});

// ── 중복 이용자 정리 ─────────────────────────────────────────────
// 이름+생년월일이 같은 묶음을 찾아 준다. 읽기 전용이다.
// 관리자만 — 기관 전체 이용자를 훑고 이용자번호·연락처가 함께 나간다.
//
// **`/:id`보다 먼저 정의해야 한다.** 아래에 두면 `/clients/duplicates` 요청이
// id="duplicates"인 이용자 조회로 들어가 404가 된다(2026-09-18에 실제로 그랬다 —
// 중복 정리 화면이 늘 "같은 이용자가 없습니다"를 띄운 원인이고, 그 사이 requireAdmin
// 게이트도 함께 우회됐다).
router.get('/duplicates', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    res.json({ groups: await findDuplicateGroups(r.organizationId) });
  } catch (err) { next(err); }
});

// ── 이용자 상세 (프로필 포함) ────────────────────────
router.get('/:id', requireAnyPagePermission(['clients', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const result = await getClientDetail(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId
    );

    // 목록은 관리자가 아니면 연락처를 가리지만 상세는 원문이다(2026-10-17 결정 #24).
    // 그래서 관리자가 아닌 사람이 연 상세는 누가 언제 누구를 봤는지 남긴다 — 휴대폰
    // "이용자 찾기" 탭(2026-12)으로 직원이 상세를 여는 길이 넓어졌다. 관리자는 목록에서도
    // 원문을 보므로 남기지 않는다(PC 화면에서 행을 누를 때마다 쌓이면 정작 봐야 할 기록이 묻힌다).
    // 개인정보 원문은 남기지 않는다 — 대상 id만.
    if (!canSeeFullContact(r.role)) {
      await recordAudit({
        organizationId: r.organizationId,
        action: AuditAction.CLIENT_DETAIL_VIEW,
        actorUid: r.uid,
        targetType: 'Client',
        targetId: result.id,
      });
    }

    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 등록 미리보기 ───────────────────────────────────────────
router.post('/bulk/preview', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const rows = parseBulkRows(BulkPreviewRowSchema, req.body, { max: BULK_ROWS_MAX });
    const result = await previewBulkClients(r.organizationId, rows);
    res.json(result);
  } catch (err) { next(err); }
});

router.post('/bulk', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const rows = parseBulkRows(BulkRowSchema, req.body, { max: BULK_ROWS_MAX });
    const result = await bulkUpsertClients(r.organizationId, rows);

    // 이용자 개인정보가 한 번에 대량으로 들어오는 경로 — 누가 몇 건을 넣었는지 남긴다.
    // 행 내용(이름·연락처)은 남기지 않는다: 감사 로그가 새 유출 경로가 되면 안 된다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_BULK_CREATE,
      actorUid: r.uid,
      targetType: 'Client',
      targetCount: rows.length,
    });

    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 종결 ────────────────────────────────────────────────────
// 권한·검증은 단건(/:id/close)과 동일하게 건별로 적용하고, 결과만 모아서 돌려준다.
router.post('/bulk-close', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { ids, closureReason } = BulkCloseSchema.parse(req.body);
    const result = await bulkCloseClients(r.organizationId, ids, r.role, r.uid, r.teamId, closureReason);
    res.json(result);
  } catch (err) { next(err); }
});

// ── 일괄 삭제 ────────────────────────────────────────────────────
// 단건 삭제와 같이 admin 이상만. 실적·상담이 있는 이용자는 건별로 실패한다.
router.post('/bulk-delete', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { ids } = BulkIdsSchema.parse(req.body);
    const result = await bulkDeleteClients(r.organizationId, ids);

    // 되돌릴 수 없는 행위 — 이용자·프로필과 소프트 삭제된 실적까지 실제로 지워진다.
    // 이름·생년월일 같은 PII 는 남기지 않는다 — id 와 건수뿐이다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_DELETE,
      actorUid: r.uid,
      targetType: 'Client',
      targetCount: result.ok.length,
      metadata: { requestedIds: ids, deletedIds: result.ok, failedCount: result.failed.length },
    });

    res.json(result);
  } catch (err) { next(err); }
});

// ── 이용자 중복 체크 (신규 등록 사전 검증용) ─────────────────────
router.post('/check-duplicate', requireAnyPagePermission(['clients', 'read'], ['records', 'read']), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { name, birthDate, phone } = CheckDuplicateSchema.parse(req.body);

    const duplicates = await checkClientDuplicate(
      r.organizationId,
      name,
      birthDate,
      phone,
      r.role,
      { uid: r.uid, teamId: r.teamId ?? null },
    );
    // duplicate(단수)는 기존 호출부 호환용으로 남긴다.
    res.json({ duplicates, duplicate: duplicates[0] ?? null });
  } catch (err) { next(err); }
});

const MergeSchema = z.object({
  keepId: z.string().min(1),
  mergeIds: z.array(z.string().min(1)).min(1).max(20),
});

// 병합하면 무엇이 어떻게 되는지 미리 보여준다. **아무것도 바꾸지 않는다.**
router.post('/merge/preview', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { keepId, mergeIds } = MergeSchema.parse(req.body);
    res.json(await planMerge(r.organizationId, keepId, mergeIds));
  } catch (err) { next(err); }
});

// 실제 병합. 되돌리기 어려운 행위라 감사 로그를 남긴다(절대 규칙 9).
router.post('/merge', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { keepId, mergeIds } = MergeSchema.parse(req.body);
    const result = await mergeClients(r.organizationId, keepId, mergeIds);

    // 이름·생년월일 같은 PII 는 남기지 않는다 — id 와 건수뿐이다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_MERGE,
      actorUid: r.uid,
      targetType: 'Client',
      targetId: keepId,
      targetCount: mergeIds.length,
      metadata: {
        mergedIds: mergeIds,
        performanceRecordsMoved: result.performanceRecordsMoved,
        performanceRecordsDropped: result.performanceRecordsDropped,
        enrollmentsMoved: result.enrollmentsMoved,
        enrollmentsDropped: result.enrollmentsDropped,
        counselingRecordsMoved: result.counselingRecordsMoved,
      },
    });

    res.json(result);
  } catch (err) { next(err); }
});

// ── 이용자 등록 ──────────────────────────────────────────────────
router.post('/', requirePagePermission('clients', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ClientCreateSchema.parse(req.body);
    const created = await createClientSingle(
      r.organizationId,
      data.name,
      data.clientNumber
    );
    res.status(201).json(created);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      res.status(409).json({ error: '같은 이용자 번호가 이미 있습니다.' });
      return;
    }
    next(err);
  }
});

// ── 이용자 이름 수정 ─────────────────────────────────────────────
router.patch('/:id', requirePagePermission('clients', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ClientUpdateSchema.parse(req.body);
    if (data.name === undefined) {
      res.status(400).json({ error: '이름을 입력해주세요.' });
      return;
    }

    const updated = await updateClientName(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      data.name
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 삭제 ──────────────────────────────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const targetId = req.params.id as string;
    await deleteClientSingle(r.organizationId, targetId);

    // 일괄 삭제와 같은 이유로 남긴다. 본 작업이 성공한 뒤에 기록한다.
    await recordAudit({
      organizationId: r.organizationId,
      action: AuditAction.CLIENT_DELETE,
      actorUid: r.uid,
      targetType: 'Client',
      targetId,
      targetCount: 1,
    });

    res.json({ ok: true });
  } catch (err) { next(err); }
});

// ── 이용자 종결 ──────────────────────────────────────────────────
router.post('/:id/close', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { closureReason } = CloseSchema.parse(req.body);
    const updated = await closeClient(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      closureReason
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 이용자 재활성화 ──────────────────────────────────────────────
router.post('/:id/reactivate', requireRole('superAdmin', 'admin', 'teamLeader'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const updated = await reactivateClient(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId
    );
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 프로필 upsert ────────────────────────────────────────────────
router.patch('/:id/profile', requirePagePermission('clients', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = ProfileSchema.parse(req.body);
    const profile = await upsertClientProfile(
      r.organizationId,
      req.params.id as string,
      r.role,
      r.uid,
      r.teamId,
      data
    );
    res.json(profile);
  } catch (err) { next(err); }
});

export default router;
