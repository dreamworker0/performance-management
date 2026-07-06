import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireSuperAdmin, type AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';

const router = Router();

const OrgSchema = z.object({
  name: z.string().min(1).max(100),
  code: z.string().min(2).max(20).regex(/^[A-Z0-9]+$/),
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
  requireReservationApproval: z.boolean().optional(),
  clientNumberPolicy: z.enum(['AUTO', 'MANUAL', 'HYBRID', 'HIDDEN']).optional(),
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
router.get('/', requireSuperAdmin, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const orgs = await prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { users: true } } },
    });
    res.json(orgs);
  } catch (err) { next(err); }
});

// ── 기관 등록 (슈퍼관리자) ──────────────────────────────────────
router.post('/', requireSuperAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = OrgSchema.parse(req.body);
    const org = await prisma.organization.create({ data });
    res.status(201).json(org);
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
  const { adminEmail, approvalLine, hideApprovalLine, requireReservationApproval, ...pgData } = data;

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
  if (requireReservationApproval !== undefined) mirror.requireReservationApproval = requireReservationApproval;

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
