import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';

// 슈퍼관리자 계정 관리 — 정본은 PG users.role (Firestore users 미러 제거, 2026-07-06).
// 승격/강등 시 클레임을 직접 갱신하고 감사 로그를 남긴다(과거 notifyRoleChange 트리거 대체).
// 라우터 전체가 requireSuperAdmin 뒤에 마운트된다(routes/index.ts).
const router = Router();

function auditLog(event: string, actorUid: string, targetUid: string, detail: Record<string, unknown> = {}) {
  // Cloud Logging에서 jsonPayload.event=super_admin_change 로 필터링 가능
  console.log(JSON.stringify({
    event: 'super_admin_change',
    action: event,
    actorUid,
    targetUid,
    ...detail,
    ts: new Date().toISOString(),
  }));
}

// ── 목록 ─────────────────────────────────────────────────────────
router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const admins = await prisma.user.findMany({
      where: { role: 'superAdmin' },
      select: { id: true, name: true, email: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    });
    res.json(admins);
  } catch (err) { next(err); }
});

// ── 승격 (이메일로 기존 가입자 찾기) ─────────────────────────────
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const { email } = z.object({ email: z.string().email() }).parse(req.body);

    const target = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
    });
    if (!target) {
      res.status(404).json({ error: '해당 이메일로 가입된 사용자가 없습니다. 먼저 앱에 로그인해야 합니다.' });
      return;
    }
    if (target.role === 'superAdmin') {
      res.status(409).json({ error: '이미 슈퍼관리자입니다.' });
      return;
    }

    const updated = await prisma.user.update({ where: { id: target.id }, data: { role: 'superAdmin' } });
    await auth.setCustomUserClaims(target.id, { role: 'superAdmin', orgId: target.organizationId });
    auditLog('promote', r.uid, target.id, { email, prevRole: target.role });

    res.json({ id: updated.id, name: updated.name, email: updated.email });
  } catch (err) { next(err); }
});

// ── 강등 (최소 1명 유지·본인 제거 금지) ──────────────────────────
router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    const id = req.params.id as string;

    const count = await prisma.user.count({ where: { role: 'superAdmin' } });
    if (count <= 1) {
      res.status(400).json({ error: '최소 1명의 슈퍼관리자가 필요합니다.' });
      return;
    }
    if (id === r.uid) {
      res.status(400).json({ error: '본인은 제거할 수 없습니다.' });
      return;
    }

    const target = await prisma.user.findFirst({ where: { id, role: 'superAdmin' } });
    if (!target) {
      res.status(404).json({ error: '슈퍼관리자를 찾을 수 없습니다.' });
      return;
    }

    await prisma.user.update({ where: { id }, data: { role: 'employee' } });
    await auth.setCustomUserClaims(id, { role: 'employee', orgId: target.organizationId });
    auditLog('demote', r.uid, id);

    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;
