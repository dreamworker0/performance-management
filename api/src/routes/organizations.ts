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
  })
  .refine(
    (d) => d.type !== 'select' || (d.options && d.options.length > 0),
    { message: 'select 타입은 options가 1개 이상 필요합니다.' },
  );

const OrgUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  address: z.string().max(200).optional(),
  phone: z.string().max(20).optional(),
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

// ── 내 기관 정보 조회 (관리자) ───────────────────────────────────
router.get('/me', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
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

// ── 내 기관 정보 수정 (관리자) ───────────────────────────────────
router.patch('/me', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = OrgUpdateSchema.parse(req.body);
    // Zod 출력 타입과 Prisma 입력 타입의 nullable/JSON 처리 차이로 정확 매핑이 어려움 — 검증은 Zod가 보장.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const org = await prisma.organization.update({ where: { id: r.organizationId }, data: data as any });
    res.json(org);
  } catch (err) { next(err); }
});

export default router;
