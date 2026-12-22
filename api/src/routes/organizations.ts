import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import {
  listOrganizations, createOrganization, softDeleteOrganization,
  restoreOrganization, reissueInviteCode, updateCoordinates, getOrganizationById, stripOrgManagerFields,
  applyOrgUpdate,
} from '../services/organizationCrudService.js';
import {
  createApplication, getMyApplication, listApplications,
  approveApplication, rejectApplication, restoreApplication, saveAiVerify,
} from '../services/organizationApplicationService.js';
import { removeUserFromOrg } from '../services/userService.js';
import { previewOrganizationPurge, purgeOrganizationData } from '../services/organizationPurgeService.js';
import { autoVerifyApplication } from '../services/applicationAutoVerifyService.js';
import { isHttpError } from '../lib/httpError.js';
import { maskEmail } from '../lib/mask.js';
import type { Request, Response, NextFunction } from 'express';
import { getLogger } from '../middleware/requestContext.js';

const router = Router();

/** 4xx·5xx 는 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);
}

const OrgSchema = z.object({
  name: z.string().min(1).max(100),
  // code 미지정 시 서버가 유일값을 자동 생성한다 (수동/일괄 등록 편의)
  code: z.string().min(2).max(20).regex(/^[A-Z0-9-]+$/).optional(),
  address: z.string().max(200).optional(),
  phone: z.string().max(20).optional(),
});

// 이용자 프로필 커스텀 필드 정의 스키마.
// key: 영문/숫자/언더스코어만 (저장 key로 직접 쓰임) — JSON path 충돌과 예약어 회피.
// label: 화면에 보일 한국어/영문 라벨.
// type: 입력 컨트롤. select는 options 필수.
const ClientExtraFieldDefSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[a-zA-Z_][a-zA-Z0-9_]*$/, 'key는 영문/숫자/언더스코어만, 영문으로 시작해야 합니다.'),
    label: z.string().min(1).max(40),
    type: z.enum(['text', 'number', 'date', 'select', 'textarea']),
    options: z.array(z.string().min(1).max(40)).max(20).optional(),
    required: z.boolean().optional(),
    // 통계 분포 노출 여부. select/number/date 에서만 의미가 있다.
    analyze: z.boolean().optional(),
    // number 전용 구간 폭(예: 10 → 0~9, 10~19). 1 이상일 때만 구간화.
    bucketSize: z.number().int().min(1).max(1000).optional(),
    // date 전용 묶음 단위.
    dateGranularity: z.enum(['year', 'month']).optional(),
  })
  .refine(
    (d) => d.type !== 'select' || (d.options && d.options.length > 0),
    { message: 'select 타입은 options가 1개 이상 필요합니다.' },
  )
  .refine(
    (d) => !d.analyze || ['select', 'number', 'date'].includes(d.type),
    { message: 'analyze는 select/number/date 타입에서만 사용할 수 있습니다.' },
  );

const OrgUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  address: z.string().max(200).optional(),
  phone: z.string().max(20).optional(),
  // ── Firestore 전용 필드 ──
  // 기관 신청·승인 워크플로 화면(정본: Firestore)이 읽는 값들. PG 컬럼이 없어
  // 저장하지 않고 아래 PATCH /me에서 Firestore 문서에만 미러한다.
  adminEmail: z.string().max(100).optional(),
  approvalLine: z.array(z.object({ title: z.string().min(1).max(20) })).max(10).optional(),
  hideApprovalLine: z.boolean().optional(),
  clientNumberPolicy: z.enum(['AUTO', 'MANUAL', 'HYBRID', 'HIDDEN']).optional(),
  // 이용자 검색 결과에 함께 보여줄 항목. 한 줄이 길어지지 않도록 최대 3개.
  // null로 PATCH하면 기본 조합(성별·나이·연락처)으로 되돌아간다.
  clientSearchFields: z
    .array(z.enum(['gender', 'age', 'birthDate', 'phone', 'district']))
    .max(3)
    .nullable()
    .optional()
    .refine((arr) => !arr || new Set(arr).size === arr.length, { message: '항목이 중복되었습니다.' }),
  // 관리자가 선언한 활성 회계연도. null로 PATCH하면 시스템 시계(현재 연도)로 초기화.
  activeFiscalYear: z.number().int().min(2000).max(2100).nullable().optional(),
  // 빈 배열로 PATCH하면 전체 제거. null도 같은 의미.
  clientExtraFieldsDef: z
    .array(ClientExtraFieldDefSchema)
    .max(30)
    .nullable()
    .optional()
    .refine(
      (arr) => {
        if (!arr) return true;
        const keys = arr.map((d) => d.key);
        return new Set(keys).size === keys.length;
      },
      { message: 'key가 중복되었습니다.' },
    ),
});

// ── 전체 기관 목록 (슈퍼관리자) ─────────────────────────────────
// status(pending/approved/rejected/deleted) 포함 — 프론트에서 탭 필터.
// 영구 삭제(purgedAt)된 행은 제외한다.
router.get('/', requireSuperAdmin, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await listOrganizations());
  } catch (err) { next(err); }
});

// ── 기관 등록 (슈퍼관리자 수동/일괄 등록) ────────────────────────
// 승인 상태로 생성하고 초대 코드를 즉시 발급한다. Firestore 미러도 함께 생성
// (배치·알림톡 스케줄러 호환 — organizationService 참고).
router.post('/', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = OrgSchema.extend({
      uniqueNumber: z.string().max(20).optional(),
      adminEmail: z.string().max(255).optional(),
      representativeName: z.string().max(50).optional(),
      applicantUid: z.string().optional(),
      applicantEmail: z.string().max(255).optional(),
    }).parse(req.body);

    res.status(201).json(await createOrganization(data));
  } catch (err) { handle(err, res, next); }
});

// ══════════════════════════════════════════════════════════════════
// 기관 신청·승인 워크플로 (Firestore → PG 이관, 2026-07-06)
// 정본 = PG. 모든 쓰기는 여기서 PG 갱신 + Firestore 미러를 함께 처리한다.
// 승인·거절 시 신청자 이메일·알림톡 발송은 기존대로 프론트(OrgApplicationList)가
// onCall 함수(sendApprovalEmail·sendManualApprovalAlimtalk 등)를 호출한다 —
// 알림톡 함수는 FS 미러를 읽으므로 그대로 동작한다.
// ══════════════════════════════════════════════════════════════════

// ── 신청 목록 (슈퍼관리자) ───────────────────────────────────────
router.get('/applications', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const status = req.query.status === 'rejected' ? 'rejected' : 'pending';
    res.json(await listApplications(status));
  } catch (err) { next(err); }
});

// ── 기관 신청 접수 (verifyToken 경로 — PG 미등록 신청자가 호출) ──
// routes/index.ts에서 authenticate 앞에 마운트된다. 서류는 서버가 Storage에 업로드
// (클라이언트 Storage 직접 쓰기 제거 → storage.rules의 applicantUid fallback 불필요).
// FS 미러 생성이 notifyNewApplication 트리거(관리자 이메일·Discord)를 발화시킨다.
// 접수 직후 자동 심사(applicationAutoVerifyService)가 서류를 읽어 승인·거절·보류를 정한다
// (2026-11-09 부활 — 차량운행일지와 같은 규칙). 보류 건은 슈퍼관리자가 수동 심사한다.
const ApplicationSchema = z.object({
  orgName: z.string().trim().min(1).max(100),
  applicantName: z.string().trim().min(1).max(50),
  // 화면이 보내도 쓰지 않는다 — 신청 이메일은 구글이 확인해 준 로그인 이메일로 고정한다(아래 핸들러).
  // 예전에는 이 값을 그대로 믿어, 남의 주소를 적어 그 사람에게 거절·승인 메일을 보내게 하거나
  // 그 사람의 신청을 "이미 신청한 기관이 있습니다"로 막을 수 있었다(2026-12-13 보안 점검 #3).
  applicantEmail: z.string().trim().max(255).optional(),
  // 승인 안내·미사용 알림 등 카카오 알림톡이 이 번호로 간다 — 유선·대표번호는 받지 못하므로
  // 휴대폰(010·011·016~019)만 받는다. 화면(src/lib/phone.ts isMobileNumber)과 같은 규칙.
  // 숫자·하이픈만 허용 — 발송 함수(functions/src/sendAlimtalk.ts)가 하이픈만 지우고 보내므로
  // 공백이 섞여 저장되면 알림톡이 실패한다.
  applicantPhone: z
    .string()
    .trim()
    .max(20)
    .refine((v) => /^[0-9-]+$/.test(v) && /^01[016789]\d{7,8}$/.test(v.replace(/-/g, '')), {
      message: '카카오톡을 받을 휴대폰 번호를 입력해주세요.',
    }),
  message: z.string().trim().max(1000).optional(),
  imageBase64: z.string().min(100),
  imageMimeType: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
});

export async function createApplicationHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string; authEmail?: string | null; authProvider?: string };
    if (r.authProvider === 'anonymous' || !r.authEmail) {
      res.status(403).json({ error: 'Google 계정으로 로그인 후 다시 시도해주세요.' }); return;
    }
    const payload = { ...ApplicationSchema.parse(req.body), applicantEmail: r.authEmail };
    const result = await createApplication(r.uid, payload, getLogger(req));

    getLogger(req).info({ orgId: result.orgId, email: maskEmail(result.email) }, '기관 신청 완료');

    // 자동 심사는 throw하지 않는다 — 실패하면 대기로 남아 수동 심사된다.
    // 응답 뒤 백그라운드로 돌리지 않는 이유: Cloud Run은 응답 후 CPU를 줄여 작업이 멈출 수 있다.
    const status = await autoVerifyApplication(
      { id: result.orgId, name: payload.orgName },
      {
        base64: payload.imageBase64.replace(/^data:([A-Za-z-+/]+);base64,/, ''),
        mimeType: payload.imageMimeType,
      },
      getLogger(req),
    );

    res.status(201).json({
      success: true,
      orgId: result.orgId,
      uniqueNumberImageUrl: result.uniqueNumberImageUrl,
      status,
    });
  } catch (err) { handle(err, res, next); }
}

// ── 내 신청 상태 (verifyToken 경로 — /pending 화면) ──────────────
export async function myApplicationHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string };
    res.json(await getMyApplication(r.uid));
  } catch (err) { handle(err, res, next); }
}

// ── 승인 (슈퍼관리자) ────────────────────────────────────────────
router.patch('/:id/approve', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    res.json(await approveApplication(r.uid, req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

// ── 거절 (슈퍼관리자) ────────────────────────────────────────────
router.patch('/:id/reject', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { reason } = z.object({ reason: z.string().trim().min(1).max(1000) }).parse(req.body);
    res.json(await rejectApplication(r.uid, req.params.id as string, reason));
  } catch (err) { handle(err, res, next); }
});

// ── 거절 취소 → 대기 복귀 (슈퍼관리자) ───────────────────────────
router.patch('/:id/restore-application', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await restoreApplication(req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

// ── AI 재분석 결과 저장 (슈퍼관리자 — OCR은 프론트가 ocrDocument onCall로 수행) ──
router.patch('/:id/ai-verify', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = z.object({
      aiVerified: z.boolean(),
      aiVerifyDetail: z.record(z.string(), z.unknown()).optional(),
      uniqueNumber: z.string().max(20).optional(),
      address: z.string().max(200).optional(),
    }).parse(req.body);

    res.json(await saveAiVerify(req.params.id as string, data));
  } catch (err) { handle(err, res, next); }
});

// ── 영구 삭제 = 데이터 파기 (슈퍼관리자) ─────────────────────────
// 삭제(유예)·반려 상태인 기관만 받는다. 무엇이 지워지고 남는지는 organizationPurgeService.
router.get('/:id/purge-preview', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await previewOrganizationPurge(req.params.id as string));
  } catch (err) { handle(err, res, next); }
});

router.delete('/:id/permanent', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    res.json(await purgeOrganizationData(req.params.id as string, removeUserFromOrg, r.uid));
  } catch (err) { handle(err, res, next); }
});

// ── 삭제 (soft, 30일 내 복구 가능 — 슈퍼관리자) ──────────────────
// 소속 직원의 API 접근은 authenticate가 기관 status로 차단한다(무소속 취급).

router.delete('/:id', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await softDeleteOrganization(req.params.id as string));
  } catch (err) { next(err); }
});

// ── 삭제 기관 복구 (슈퍼관리자) ──────────────────────────────────
router.post('/:id/restore', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await restoreOrganization(req.params.id as string));
  } catch (err) { next(err); }
});

// ── 초대 코드 재발급 (자기 기관 admin 또는 슈퍼관리자) ───────────
router.post('/:id/invite-code', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = req.params.id as string;
    const allowed = r.role === 'superAdmin' || (r.role === 'admin' && r.organizationId === orgId);
    if (!allowed) { res.status(403).json({ error: '권한이 없습니다.' }); return; }

    res.json(await reissueInviteCode(orgId));
  } catch (err) { next(err); }
});

// ── 지도 좌표 수정 (슈퍼관리자) ──────────────────────────────────
router.patch('/:id/coordinates', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { lat, lng } = z.object({
      lat: z.number().min(33).max(43),   // 한반도 위경도 범위
      lng: z.number().min(124).max(132),
    }).parse(req.body);

    res.json(await updateCoordinates(req.params.id as string, lat, lng));
  } catch (err) { next(err); }
});

// ── 내 기관 정보 조회 (인증된 사용자) ───────────────────────────────────
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const org = await getOrganizationById(r.organizationId);
    // 직원 초대·기관 설정을 다루는 사람에게만 관리 전용 필드(초대 코드·신청 정보)를 준다.
    // requirePagePermission과 같은 해석: superAdmin·admin·teamLeader는 항상, 그 외는 직원 관리 권한.
    const canManage = r.role === 'superAdmin' || r.role === 'admin' || r.role === 'teamLeader'
      || (r.pagePermissions?.employees ?? 'none') !== 'none';
    res.json(canManage ? org : stripOrgManagerFields(org));
  } catch (err) { handle(err, res, next); }
});

// ── 내 기관 정보 수정 (관리자) ───────────────────────────────────
router.patch('/me', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = OrgUpdateSchema.parse(req.body);
    const org = await applyOrgUpdate(r.organizationId, data);
    res.json(org);
  } catch (err) { next(err); }
});

// ── 기관 정보 수정 (슈퍼관리자, 임의 기관) ───────────────────────
router.patch('/:id', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const data = OrgUpdateSchema.parse(req.body);
    const org = await applyOrgUpdate(orgId, data, { allowMissingPgRow: true });
    res.json(org ?? { id: orgId });
  } catch (err) { next(err); }
});

export default router;
