import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

const PartnerCreateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  partnerTypeId: z.string(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional().default(true),
});

const PartnerUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  partnerTypeId: z.string().optional(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional(),
});

// ── 단체 목록 ──────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const isActiveQ = req.query.isActive as string | undefined;
    const search = (req.query.search as string | undefined)?.trim();

    const partners = await prisma.partnerOrganization.findMany({
      where: {
        organizationId: r.organizationId,
        ...(isActiveQ === 'true' ? { isActive: true } : {}),
        ...(isActiveQ === 'false' ? { isActive: false } : {}),
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      include: { partnerType: { select: { id: true, name: true } } },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    res.json(partners);
  } catch (err) { next(err); }
});

// ── 단일 조회 ──────────────────────────────────────────────────
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const partner = await prisma.partnerOrganization.findFirst({
      where: { id, organizationId: r.organizationId },
      include: { partnerType: { select: { id: true, name: true } } },
    });
    if (!partner || partner.organizationId !== r.organizationId) {
      res.status(404).json({ error: '단체를 찾을 수 없습니다.' });
      return;
    }
    res.json(partner);
  } catch (err) { next(err); }
});

// ── 등록 ────────────────────────────────────────────────────────
router.post('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const data = PartnerCreateSchema.parse(req.body);

    // 같은 기관의 partnerType인지 검증
    const type = await prisma.partnerType.findFirst({
      where: { id: data.partnerTypeId, organizationId: r.organizationId },
    });
    if (!type || type.organizationId !== r.organizationId) {
      res.status(404).json({ error: '단체유형을 찾을 수 없습니다.' });
      return;
    }

    const created = await prisma.partnerOrganization.create({
      data: { ...data, organizationId: r.organizationId },
      include: { partnerType: { select: { id: true, name: true } } },
    });
    res.status(201).json(created);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      res.status(409).json({ error: '같은 이름의 단체가 이미 있습니다.' });
      return;
    }
    next(err);
  }
});

// ── 수정 ────────────────────────────────────────────────────────
router.patch('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.partnerOrganization.findFirst({
      where: { id, organizationId: r.organizationId },
    });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '단체를 찾을 수 없습니다.' });
      return;
    }

    const data = PartnerUpdateSchema.parse(req.body);

    if (data.partnerTypeId) {
      const type = await prisma.partnerType.findFirst({
        where: { id: data.partnerTypeId, organizationId: r.organizationId },
      });
      if (!type || type.organizationId !== r.organizationId) {
        res.status(404).json({ error: '단체유형을 찾을 수 없습니다.' });
        return;
      }
    }

    const updated = await prisma.partnerOrganization.update({
      where: { id },
      data,
      include: { partnerType: { select: { id: true, name: true } } },
    });
    res.json(updated);
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      res.status(409).json({ error: '같은 이름의 단체가 이미 있습니다.' });
      return;
    }
    next(err);
  }
});

// ── 삭제 ────────────────────────────────────────────────────────
router.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

    const id = req.params.id as string;
    const existing = await prisma.partnerOrganization.findFirst({
      where: { id, organizationId: r.organizationId },
    });
    if (!existing || existing.organizationId !== r.organizationId) {
      res.status(404).json({ error: '단체를 찾을 수 없습니다.' });
      return;
    }

    await prisma.partnerOrganization.delete({ where: { id } });
    res.status(204).end();
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2003') {
      res.status(409).json({ error: '실적이 등록된 단체는 삭제할 수 없습니다. 비활성으로 전환하세요.' });
      return;
    }
    next(err);
  }
});

export default router;
