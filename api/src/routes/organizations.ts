import { Router } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import {
  mirrorOrgUpdate, mirrorOrgDelete, assignUniqueInviteCode, generateInviteCode,
} from '../services/organizationService.js';
import { removeUserFromOrg } from '../services/userService.js';
import { maskEmail } from '../lib/mask.js';
import type { Request, Response, NextFunction } from 'express';
import { getLogger } from '../middleware/requestContext.js';

const router = Router();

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
    const orgs = await prisma.organization.findMany({
      where: { purgedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { users: true } } },
    });
    res.json(orgs);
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

    // code 미지정 시 유일값 자동 생성 (충돌 시 재시도)
    let org = null;
    for (let attempt = 0; attempt < 5 && !org; attempt++) {
      const code = data.code ?? `ORG-${generateInviteCode()}`;
      try {
        org = await prisma.organization.create({
          data: { ...data, code, status: 'approved', approvedAt: new Date() },
        });
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002' && !data.code) continue;
        throw err;
      }
    }
    if (!org) { res.status(500).json({ error: '기관 코드 생성에 실패했습니다.' }); return; }

    const inviteCode = await assignUniqueInviteCode(org.id);
    await mirrorOrgUpdate(org.id, {
      name: org.name,
      address: org.address ?? null,
      phone: org.phone ?? null,
      uniqueNumber: data.uniqueNumber ?? null,
      adminEmail: data.adminEmail ?? null,
      representativeName: data.representativeName ?? null,
      status: 'approved',
      inviteCode,
      approvedAt: org.approvedAt,
      createdAt: org.createdAt,
    });
    res.status(201).json({ ...org, inviteCode });
  } catch (err) { next(err); }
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
    const apps = await prisma.organization.findMany({
      where: { status, purgedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    res.json(apps);
  } catch (err) { next(err); }
});

// ── 기관 신청 접수 (verifyToken 경로 — PG 미등록 신청자가 호출) ──
// routes/index.ts에서 authenticate 앞에 마운트된다. 서류는 서버가 Storage에 업로드
// (클라이언트 Storage 직접 쓰기 제거 → storage.rules의 applicantUid fallback 불필요).
// FS 미러 생성이 notifyNewApplication 트리거(관리자 이메일·Discord)를 발화시킨다.
// AI 자동심사(구 autoVerifyDocument)는 폐기 — 전건 수동 심사로 전환하고,
// 슈퍼관리자 화면의 AI 재분석(ocrDocument onCall)으로 보조한다.
const ApplicationSchema = z.object({
  orgName: z.string().trim().min(1).max(100),
  applicantName: z.string().trim().min(1).max(50),
  applicantEmail: z.string().trim().email().max(255),
  applicantPhone: z.string().trim().min(1).max(20),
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
    const r = req as Request & { uid: string };
    const payload = ApplicationSchema.parse(req.body);
    const email = payload.applicantEmail.toLowerCase();

    // 동일 이메일로 pending/approved 기관이 있으면 중복 신청 차단 (rejected는 재신청 허용)
    const existing = await prisma.organization.findFirst({
      where: { applicantEmail: email, status: { in: ['pending', 'approved'] }, purgedAt: null },
      select: { id: true },
    });
    if (existing) {
      res.status(409).json({ error: '이미 신청한 기관이 있습니다. 이메일로 발송된 초대 코드를 확인하거나, 문의해주세요.' });
      return;
    }

    // 이미지 디코딩·용량 검증
    const base64Data = payload.imageBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
    let fileBuffer: Buffer;
    try {
      fileBuffer = Buffer.from(base64Data, 'base64');
    } catch {
      res.status(400).json({ error: '잘못된 이미지 형식입니다.' });
      return;
    }
    if (fileBuffer.byteLength > 5 * 1024 * 1024) {
      res.status(400).json({ error: '파일 크기는 5MB를 초과할 수 없습니다.' });
      return;
    }

    // PG 신청 행 생성 (code는 임시 유일값 — 승인 시 초대 코드가 별도 발급됨)
    const org = await prisma.organization.create({
      data: {
        name: payload.orgName,
        code: `APP-${randomUUID().slice(0, 12).toUpperCase()}`,
        status: 'pending',
        applicantUid: r.uid,
        applicantEmail: email,
        applicantName: payload.applicantName,
        applicantPhone: payload.applicantPhone,
        message: payload.message ?? '',
        aiVerified: false,
      },
    });

    // 증빙서류 Storage 업로드 (실패 시 신청 행 롤백)
    let uniqueNumberImageUrl: string;
    try {
      const { getStorage } = await import('firebase-admin/storage');
      const bucketName =
        process.env.FIREBASE_STORAGE_BUCKET
        ?? `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`;
      const bucket = getStorage().bucket(bucketName);
      const ext = payload.imageMimeType === 'application/pdf' ? 'pdf' : 'jpg';
      const filePath = `organizations/${org.id}/uniqueNumberImage.${ext}`;
      const token = randomUUID();
      await bucket.file(filePath).save(fileBuffer, {
        metadata: {
          contentType: payload.imageMimeType,
          metadata: { firebaseStorageDownloadTokens: token },
        },
      });
      uniqueNumberImageUrl =
        `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filePath)}?alt=media&token=${token}`;
    } catch (uploadErr) {
      getLogger(req).error({ err: uploadErr }, '기관 신청 서류 업로드 실패 — 신청 롤백');
      await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
      res.status(500).json({ error: '신청을 처리하는 중에 시스템 오류가 발생했습니다.' });
      return;
    }

    await prisma.organization.update({ where: { id: org.id }, data: { uniqueNumberImageUrl } });

    // FS 미러 생성 → notifyNewApplication 트리거(관리자 알림) 발화
    await mirrorOrgUpdate(org.id, {
      name: org.name,
      applicantUid: r.uid,
      applicantEmail: email,
      applicantName: payload.applicantName,
      applicantPhone: payload.applicantPhone,
      message: payload.message ?? '',
      status: 'pending',
      aiVerified: false,
      uniqueNumberImageUrl,
      createdAt: org.createdAt,
      updatedAt: new Date(),
    });

    getLogger(req).info({ orgId: org.id, email: maskEmail(email) }, '기관 신청 완료');
    res.status(201).json({ success: true, orgId: org.id, uniqueNumberImageUrl });
  } catch (err) { next(err); }
}

// ── 내 신청 상태 (verifyToken 경로 — /pending 화면) ──────────────
export async function myApplicationHandler(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const r = req as Request & { uid: string };
    const app = await prisma.organization.findFirst({
      where: { applicantUid: r.uid, purgedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, name: true, status: true, rejectReason: true,
        createdAt: true, approvedAt: true, rejectedAt: true,
      },
    });
    if (!app) { res.status(404).json({ error: '신청 내역이 없습니다.' }); return; }
    res.json(app);
  } catch (err) { next(err); }
}

// ── 승인 (슈퍼관리자) ────────────────────────────────────────────
router.patch('/:id/approve', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const target = await prisma.organization.findFirst({ where: { id: orgId, purgedAt: null } });
    if (!target) { res.status(404).json({ error: '기관을 찾을 수 없습니다.' }); return; }

    const approvedAt = new Date();
    const inviteCode = await assignUniqueInviteCode(orgId, {
      status: 'approved', approvedAt, rejectedAt: null, rejectReason: null,
    });
    await mirrorOrgUpdate(orgId, {
      status: 'approved', approvedAt, inviteCode, rejectedAt: null, rejectReason: null,
    });

    const org = await prisma.organization.findUnique({ where: { id: orgId } });

    // 기관 승인은 그 기관의 모든 사용자에게 접근을 여는 행위다.
    // organizationId 는 null 로 둔다 — 슈퍼관리자 행위는 특정 기관에 속하지 않는다.
    // 대상 기관은 targetId 로 남는다.
    await recordAudit({
      organizationId: null,
      action: AuditAction.ORGANIZATION_DECISION,
      actorUid: (req as AuthenticatedRequest).uid,
      targetType: 'Organization',
      targetId: orgId,
      metadata: { decision: 'approved' },
    });

    res.json(org);
  } catch (err) { next(err); }
});

// ── 거절 (슈퍼관리자) ────────────────────────────────────────────
router.patch('/:id/reject', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const { reason } = z.object({ reason: z.string().trim().min(1).max(1000) }).parse(req.body);

    const rejectedAt = new Date();
    const org = await prisma.organization.update({
      where: { id: orgId },
      data: { status: 'rejected', rejectedAt, rejectReason: reason },
    });
    await mirrorOrgUpdate(orgId, { status: 'rejected', rejectedAt, rejectReason: reason });

    // 거절 사유는 슈퍼관리자가 직접 쓴 문장이라 개인정보가 섞일 수 있다 —
    // 사유 원문은 organizations 테이블에 이미 있으므로 여기엔 길이만 남긴다.
    await recordAudit({
      organizationId: null,
      action: AuditAction.ORGANIZATION_DECISION,
      actorUid: (req as AuthenticatedRequest).uid,
      targetType: 'Organization',
      targetId: orgId,
      metadata: { decision: 'rejected', reasonLength: reason.length },
    });

    res.json(org);
  } catch (err) { next(err); }
});

// ── 거절 취소 → 대기 복귀 (슈퍼관리자) ───────────────────────────
router.patch('/:id/restore-application', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const org = await prisma.organization.update({
      where: { id: orgId },
      data: { status: 'pending', rejectedAt: null, rejectReason: null },
    });
    await mirrorOrgUpdate(orgId, { status: 'pending', rejectedAt: null, rejectReason: null });
    res.json(org);
  } catch (err) { next(err); }
});

// ── AI 재분석 결과 저장 (슈퍼관리자 — OCR은 프론트가 ocrDocument onCall로 수행) ──
router.patch('/:id/ai-verify', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const data = z.object({
      aiVerified: z.boolean(),
      aiVerifyDetail: z.record(z.string(), z.unknown()).optional(),
      uniqueNumber: z.string().max(20).optional(),
      address: z.string().max(200).optional(),
    }).parse(req.body);

    const org = await prisma.organization.update({
      where: { id: orgId },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: data as any,
    });
    await mirrorOrgUpdate(orgId, data);
    res.json(org);
  } catch (err) { next(err); }
});

// ── 삭제 (soft, 30일 내 복구 가능 — 슈퍼관리자) ──────────────────
// 소속 직원의 API 접근은 authenticate가 기관 status로 차단한다(무소속 취급).
router.delete('/:id/permanent', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const members = await prisma.user.findMany({
      where: { organizationId: orgId },
      select: { id: true },
    });
    for (const m of members) {
      await removeUserFromOrg(m.id);
    }
    // PG 행은 FK 무결성(실적·이용자 등) 때문에 지우지 않고 purgedAt으로 목록에서 제외
    await prisma.organization.update({
      where: { id: orgId },
      data: { status: 'deleted', deletedAt: new Date(), purgedAt: new Date(), inviteCode: null },
    });
    await mirrorOrgDelete(orgId);
    res.json({ ok: true, removedMembers: members.length });
  } catch (err) { next(err); }
});

router.delete('/:id', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const deletedAt = new Date();
    const org = await prisma.organization.update({
      where: { id: orgId },
      data: { status: 'deleted', deletedAt },
    });
    await mirrorOrgUpdate(orgId, { status: 'deleted', deletedAt });
    res.json(org);
  } catch (err) { next(err); }
});

// ── 삭제 기관 복구 (슈퍼관리자) ──────────────────────────────────
router.post('/:id/restore', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const org = await prisma.organization.update({
      where: { id: orgId },
      data: { status: 'approved', deletedAt: null },
    });
    await mirrorOrgUpdate(orgId, { status: 'approved', deletedAt: null });
    res.json(org);
  } catch (err) { next(err); }
});

// ── 초대 코드 재발급 (자기 기관 admin 또는 슈퍼관리자) ───────────
router.post('/:id/invite-code', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = req.params.id as string;
    const allowed = r.role === 'superAdmin' || (r.role === 'admin' && r.organizationId === orgId);
    if (!allowed) { res.status(403).json({ error: '권한이 없습니다.' }); return; }

    const inviteCode = await assignUniqueInviteCode(orgId);
    await mirrorOrgUpdate(orgId, { inviteCode });
    res.json({ inviteCode });
  } catch (err) { next(err); }
});

// ── 지도 좌표 수정 (슈퍼관리자) ──────────────────────────────────
router.patch('/:id/coordinates', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.params.id as string;
    const { lat, lng } = z.object({
      lat: z.number().min(33).max(43),   // 한반도 위경도 범위
      lng: z.number().min(124).max(132),
    }).parse(req.body);

    const org = await prisma.organization.update({ where: { id: orgId }, data: { lat, lng } });
    await mirrorOrgUpdate(orgId, { lat, lng });
    res.json(org);
  } catch (err) { next(err); }
});

// ── 내 기관 정보 조회 (인증된 사용자) ───────────────────────────────────
router.get('/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const org = await prisma.organization.findUnique({
      where: { id: r.organizationId },
      include: { _count: { select: { users: true } } },
    });
    if (!org) { res.status(404).json({ error: '기관을 찾을 수 없습니다.' }); return; }
    res.json(org);
  } catch (err) { next(err); }
});

// 기관 정보 수정 공통 처리 — 기관 정보 쓰기의 단일 창구.
// PG(사본)를 갱신하고, 워크플로 정본인 Firestore organizations/{id}에 미러한다.
// 클라이언트가 두 저장소를 각각 쓰던 이중 경로를 서버로 일원화한다.
// Firestore 미러 실패는 그대로 throw(5xx) — 정본·미러 불일치를 성공으로 위장하지 않음, 재시도는 멱등.
// (docs/plans/2026-07-06-data-boundary-unify.md)
async function applyOrgUpdate(
  orgId: string,
  data: z.infer<typeof OrgUpdateSchema>,
  opts: { allowMissingPgRow?: boolean } = {},
) {
  // Firestore 전용 필드는 PG 컬럼이 없으므로 분리한다.
  const { adminEmail, approvalLine, hideApprovalLine, ...pgData } = data;

  let org: unknown = null;
  try {
    // Zod 출력 타입과 Prisma 입력 타입의 nullable/JSON 처리 차이로 정확 매핑이 어려움 — 검증은 Zod가 보장.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    org = await prisma.organization.update({ where: { id: orgId }, data: pgData as any });
  } catch (err) {
    // PG에 사본이 없는 기관(아직 가입자 0명) — Firestore가 유일한 원본이므로 미러만 진행.
    if (!(opts.allowMissingPgRow && (err as { code?: string }).code === 'P2025')) throw err;
  }

  const mirror: Record<string, unknown> = {};
  if (data.name !== undefined) mirror.name = data.name;
  if (data.address !== undefined) mirror.address = data.address;
  if (data.phone !== undefined) mirror.phone = data.phone;
  if (adminEmail !== undefined) mirror.adminEmail = adminEmail;
  if (approvalLine !== undefined) mirror.approvalLine = approvalLine;
  if (hideApprovalLine !== undefined) mirror.hideApprovalLine = hideApprovalLine;

  if (Object.keys(mirror).length > 0) {
    const { getFirestore } = await import('firebase-admin/firestore');
    await getFirestore().collection('organizations').doc(orgId).update(mirror);
  }

  return org;
}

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
