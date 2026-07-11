import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { requirePagePermission } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { isHttpError } from '../lib/httpError.js';

const router = Router();


const BulkCreateSchema = z.object({
  categoryId: z.string(),
  clientIds: z.array(z.string()).min(1).max(500),
  defaultIsPaid: z.boolean().nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});

async function assertCategoryAccess(
  r: AuthenticatedRequest,
  categoryId: string,
): Promise<void> {
  if (!r.organizationId) {
    throw { status: 403, message: '기관 정보가 없습니다.' };
  }
  const category = await prisma.category.findFirst({
    where: { id: categoryId, organizationId: r.organizationId },
  });
  if (!category || category.organizationId !== r.organizationId) {
    throw { status: 404, message: '사업을 찾을 수 없습니다.' };
  }
  if (!category.isLeaf) {
    throw { status: 400, message: '명단은 사업 단위(leaf)에만 등록할 수 있습니다.' };
  }
  // instructor/teamLeader는 담당(개인·강사·팀) 또는 미지정 사업만 접근 가능.
  if (r.role === 'instructor' || r.role === 'teamLeader') {
    const assignedUserIds = category.assignedUserIds ?? [];
    const assignedTeamIds = category.assignedTeamIds ?? [];
    const instructorUserIds = category.instructorUserIds ?? [];
    const isPersonal = assignedUserIds.includes(r.uid);
    const isInstructor = instructorUserIds.includes(r.uid);
    const isTeam = !!r.teamId && assignedTeamIds.includes(r.teamId);
    const isUnassigned =
      assignedUserIds.length === 0 && assignedTeamIds.length === 0 && instructorUserIds.length === 0;
    if (!isPersonal && !isInstructor && !isTeam && !isUnassigned) {
      throw { status: 403, message: '담당 사업이 아닙니다.' };
    }
  }
}

// ── 사업별 명단 조회 ────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const categoryId = req.query.categoryId as string | undefined;
    if (!categoryId) { res.status(400).json({ error: 'categoryId가 필요합니다.' }); return; }

    try {
      await assertCategoryAccess(r, categoryId);
    } catch (e) {
      if (isHttpError(e)) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      throw e;
    }

    const enrollments = await prisma.programEnrollment.findMany({
      where: { categoryId, organizationId: r.organizationId },
      include: {
        client: {
          select: {
            id: true,
            clientNumber: true,
            name: true,
            status: true,
            profile: { select: { gender: true, birthDate: true, phone: true } },
          },
        },
        registeredBy: { select: { id: true, name: true } },
      },
      orderBy: { client: { name: 'asc' } },
    });

    res.json(enrollments);
  } catch (err) { next(err); }
});

// ── 명단 등록 (bulk: 여러 이용자 한 번에) ───────────────────────
router.post('/', requirePagePermission('enrollments', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = BulkCreateSchema.parse(req.body);

    try {
      await assertCategoryAccess(r, data.categoryId);
    } catch (e) {
      if (isHttpError(e)) {
        res.status(e.status).json({ error: e.message });
        return;
      }
      throw e;
    }

    // 같은 기관의 이용자인지 검증
    const validClients = await prisma.client.findMany({
      where: { id: { in: data.clientIds }, organizationId: r.organizationId },
      select: { id: true },
    });
    const validIds = new Set(validClients.map((c) => c.id));
    const filtered = data.clientIds.filter((id) => validIds.has(id));

    // skipDuplicates: 이미 등록된 이용자는 무시
    const result = await prisma.programEnrollment.createMany({
      data: filtered.map((clientId) => ({
        organizationId: r.organizationId!,
        categoryId: data.categoryId,
        clientId,
        defaultIsPaid: data.defaultIsPaid ?? null,
        note: data.note ?? null,
        registeredById: r.uid,
      })),
      skipDuplicates: true,
    });

    res.status(201).json({ added: result.count, requested: data.clientIds.length });
  } catch (err) { next(err); }
});

// ── 명단 제거 ───────────────────────────────────────────────────
router.delete('/:id', requirePagePermission('enrollments', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.programEnrollment.findFirst({
      where: { id, organizationId: r.organizationId },
    });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '명단을 찾을 수 없습니다.' });
      return;
    }

    // instructor/teamLeader는 담당 사업의 명단만 제거 가능 (단건 id 우회 방지)
    if (r.role === 'instructor' || r.role === 'teamLeader') {
      try {
        await assertCategoryAccess(r, existing.categoryId);
      } catch (e) {
        if (isHttpError(e)) { res.status(e.status).json({ error: e.message }); return; }
        throw e;
      }
    }

    await prisma.programEnrollment.delete({ where: { id } });
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
