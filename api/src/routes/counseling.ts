import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import type { Request, Response, NextFunction } from 'express';
import { canEditRecord, requirePagePermission } from '../middleware/auth.js';
import { DateParam, blankToUndefined } from '../lib/dateParam.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

// 상담은 전용 화면·메뉴가 없어(프론트 CounselingRecordForm은 미배선) 실적 화면과
// 같은 records 권한으로 집행한다. 목록은 employee·instructor를 본인 작성분으로
// 좁히지만, 그 위 역할은 기관 전체 상담 내용(평문)을 읽으므로 게이트가 필요하다.
router.use(requirePagePermission('records'));

const CounselingTypeEnum = z.enum(['INDIVIDUAL', 'FAMILY', 'GROUP', 'CRISIS']);
const CounselingMethodEnum = z.enum(['FACE_TO_FACE', 'PHONE', 'ONLINE', 'VISIT']);

const RecordSchema = z.object({
  date: DateParam,
  type: CounselingTypeEnum,
  method: CounselingMethodEnum,
  clientId: z.string().nullable().optional(), // M3: Client FK. 외부인은 null
  durationMinutes: z.number().int().min(1).max(480).optional(),
  content: z.string().max(1000).optional(),
  followUpRequired: z.boolean().optional().default(false),
});

// 목록 조회 쿼리 — 검증 없이 넘기면 잘못된 날짜·유형이 그대로 Prisma에 닿아 500이 된다.
// 한 번에 내려줄 수 있는 최대 건수. 상한이 없어 기관 전체 상담이 통째로 나갔다.
const COUNSELING_LIMIT_MAX = 1000;

const ListQuerySchema = z.object({
  from: z.preprocess(blankToUndefined, DateParam.optional()),
  to: z.preprocess(blankToUndefined, DateParam.optional()),
  type: z.preprocess(blankToUndefined, CounselingTypeEnum.optional()),
  method: z.preprocess(blankToUndefined, CounselingMethodEnum.optional()),
  clientId: z.string().optional(),
  limit: z.coerce.number().int().min(1).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

// clientId가 현재 기관 소속 이용자인지 검증한다. (교차 기관 참조 차단)
async function isClientInOrg(clientId: string, orgId: string): Promise<boolean> {
  const client = await prisma.client.findFirst({
    where: { id: clientId, organizationId: orgId },
  });
  return !!client && client.organizationId === orgId;
}

// ── 상담 실적 목록 ──────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const { from, to, type, method, clientId, limit, offset } = ListQuerySchema.parse(req.query);

    // employee/instructor: 본인 작성분만. admin 이상은 전체.
    const userFilter =
      r.role === 'employee' || r.role === 'instructor' ? { userId: r.uid } : {};

    const records = await prisma.counselingRecord.findMany({
      where: {
        organizationId: orgId,
        ...userFilter,
        ...(type && { type: type as never }),
        ...(method && { method: method as never }),
        ...(clientId && { clientId }),
        ...(from && to && { date: { gte: new Date(from), lte: new Date(to) } }),
      },
      include: {
        user: { select: { id: true, name: true } },
        client: { select: { id: true, clientNumber: true, name: true } },
      },
      orderBy: { date: 'desc' },
      take: Math.min(limit ?? COUNSELING_LIMIT_MAX, COUNSELING_LIMIT_MAX),
      skip: offset ?? 0,
    });
    res.json(records);
  } catch (err) { next(err); }
});

// ── 상담 실적 등록 ──────────────────────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = RecordSchema.parse(req.body);

    // clientId가 있으면 같은 기관 소속인지 검증
    if (data.clientId && !(await isClientInOrg(data.clientId, orgId))) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const record = await prisma.counselingRecord.create({
      data: {
        ...data,
        date: new Date(data.date),
        organizationId: orgId,
        userId: r.uid,
      },
    });
    res.status(201).json(record);
  } catch (err) { next(err); }
});

// ── 상담 실적 수정 ──────────────────────────────────────────────
router.patch('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const existing = await prisma.counselingRecord.findFirst({
      where: { id: req.params.id as string, organizationId: orgId },
    });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ error: '실적을 찾을 수 없습니다.' }); return;
    }
    if (!canEditRecord({ createdById: existing.userId }, r)) {
      res.status(403).json({ error: '본인이 작성한 실적만 수정할 수 있습니다.' }); return;
    }

    const data = RecordSchema.partial().parse(req.body);

    // 수정으로 clientId를 바꾸는 경우에도 같은 기관 소속인지 검증 (교차 기관 연결 차단)
    if (data.clientId && !(await isClientInOrg(data.clientId, orgId))) {
      res.status(404).json({ error: '이용자를 찾을 수 없습니다.' });
      return;
    }

    const updated = await prisma.counselingRecord.update({
      where: { id: req.params.id as string },
      data: { ...data, ...(data.date && { date: new Date(data.date) }) },
    });
    res.json(updated);
  } catch (err) { next(err); }
});

// ── 상담 실적 삭제 ──────────────────────────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const orgId = r.organizationId;
    if (!orgId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    const existing = await prisma.counselingRecord.findFirst({
      where: { id: req.params.id as string, organizationId: orgId },
    });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ error: '실적을 찾을 수 없습니다.' }); return;
    }
    if (!canEditRecord({ createdById: existing.userId }, r)) {
      res.status(403).json({ error: '본인이 작성한 실적만 삭제할 수 있습니다.' }); return;
    }
    await prisma.counselingRecord.delete({ where: { id: req.params.id as string } });
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
