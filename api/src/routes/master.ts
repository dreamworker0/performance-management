import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma.js';
import { requireAdmin } from '../middleware/auth.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

const router = Router();

const NameSchema = z.object({ name: z.string().trim().min(1).max(50) });
const NameWithOrderSchema = NameSchema.extend({ order: z.number().int().min(0).default(0) });

// 4종 마스터를 같은 패턴으로 처리하기 위한 헬퍼.
// IncomeBracket만 order 필드를 추가로 가진다.
type MasterModel = 'adminDistrict' | 'disabilityType' | 'incomeBracket' | 'partnerType' | 'team';


// 5종 마스터 테이블이 같은 CRUD 패턴을 가져 model 변수로 동적 dispatch한다.
// Prisma Client는 정적 키 인덱싱만 지원하므로 이 함수 안에서만 any를 허용한다.
/* eslint-disable @typescript-eslint/no-explicit-any */
function makeCrudRoutes(model: MasterModel, hasOrder = false) {
  const sub = Router();
  const schema = hasOrder ? NameWithOrderSchema : NameSchema;

  // 목록 조회 — 인증된 모든 사용자
  sub.get('/', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

      const rows = await (prisma[model] as any).findMany({
        where: { organizationId: r.organizationId },
        orderBy: hasOrder ? [{ order: 'asc' }, { name: 'asc' }] : { name: 'asc' },
      });
      res.json(rows);
    } catch (err) { next(err); }
  });

  // 생성·수정·삭제는 admin 이상
  sub.post('/', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

      const data = schema.parse(req.body);
      const created = await (prisma[model] as any).create({
        data: { ...data, organizationId: r.organizationId },
      });
      res.status(201).json(created);
    } catch (err: unknown) {
      // unique 위반 (이름 중복)
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
        res.status(409).json({ error: '같은 이름이 이미 있습니다.' });
        return;
      }
      next(err);
    }
  });

  sub.patch('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

      const existing = await (prisma[model] as any).findUnique({ where: { id: req.params.id } });
      if (!existing || existing.organizationId !== r.organizationId) {
        res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
        return;
      }

      const data = schema.partial().parse(req.body);
      const updated = await (prisma[model] as any).update({
        where: { id: req.params.id },
        data,
      });
      res.json(updated);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
        res.status(409).json({ error: '같은 이름이 이미 있습니다.' });
        return;
      }
      next(err);
    }
  });

  sub.delete('/:id', requireAdmin, async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }

      const existing = await (prisma[model] as any).findUnique({ where: { id: req.params.id } });
      if (!existing || existing.organizationId !== r.organizationId) {
        res.status(404).json({ error: '항목을 찾을 수 없습니다.' });
        return;
      }
      await (prisma[model] as any).delete({ where: { id: req.params.id } });
      res.status(204).end();
    } catch (err: unknown) {
      // FK 위반 — 사용 중인 마스터는 삭제 불가
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2003') {
        res.status(409).json({ error: '사용 중인 항목은 삭제할 수 없습니다.' });
        return;
      }
      next(err);
    }
  });

  return sub;
}

router.use('/districts', makeCrudRoutes('adminDistrict'));
router.use('/disability-types', makeCrudRoutes('disabilityType'));
router.use('/income-brackets', makeCrudRoutes('incomeBracket', true));
router.use('/partner-types', makeCrudRoutes('partnerType'));
router.use('/teams', makeCrudRoutes('team'));

export default router;
/* eslint-enable @typescript-eslint/no-explicit-any */
