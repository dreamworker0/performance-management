import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';
import type { Request, Response, NextFunction } from 'express';
import { logger } from '../lib/logger.js';

// 슈퍼관리자 계정 관리 — 정본은 PG users.role (Firestore users 미러 제거, 2026-07-06).
// 승격/강등 시 클레임을 직접 갱신하고 감사 로그를 남긴다(과거 notifyRoleChange 트리거 대체).
// 라우터 전체가 requireSuperAdmin 뒤에 마운트된다(routes/index.ts).
const router = Router();

function auditLog(event: string, actorUid: string, targetUid: string, detail: Record<string, unknown> = {}) {
  // Cloud Logging에서 jsonPayload.event=super_admin_change 로 필터링 가능
  logger.info({
    event: 'super_admin_change',
    action: event,
    actorUid,
    targetUid,
    ...detail,
  }, '슈퍼관리자 권한 변경');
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

    if (id === r.uid) {
      res.status(400).json({ error: '본인은 제거할 수 없습니다.' });
      return;
    }

    const target = await prisma.user.findFirst({ where: { id } });
    if (!target) {
      res.status(404).json({ error: '슈퍼관리자를 찾을 수 없습니다.' });
      return;
    }

    if (target.role === 'superAdmin') {
      const count = await prisma.user.count({ where: { role: 'superAdmin' } });
      if (count <= 1) {
        res.status(400).json({ error: '최소 1명의 슈퍼관리자가 필요합니다.' });
        return;
      }
      // PG(정본) 먼저 갱신 — API는 매 요청 DB role을 읽으므로 이 시점부터 즉시 차단된다.
      await prisma.user.update({ where: { id }, data: { role: 'employee' } });
    } else {
      // PG에서는 이미 강등된 대상 — 이전 시도에서 클레임·세션 회수가 실패한 건만
      // 재수행을 허용한다(멱등 재시도). 그 외에는 기존 동작대로 404.
      const fbUser = await auth.getUser(id).catch(() => null);
      if (fbUser?.customClaims?.role !== 'superAdmin') {
        res.status(404).json({ error: '슈퍼관리자를 찾을 수 없습니다.' });
        return;
      }
    }

    try {
      await auth.setCustomUserClaims(id, { role: 'employee', orgId: target.organizationId });
      // 세션 즉시 회수 — 기존 ID 토큰의 superAdmin 클레임이 만료(최대 1시간)까지
      // Functions 등 토큰 기반 검사를 통과하는 창을 닫는다. 클라이언트의 30초
      // 토큰 체크가 user-token-expired를 감지해 자동 로그아웃된다.
      await auth.revokeRefreshTokens(id);
    } catch (claimErr) {
      // PG는 이미 강등됐으므로 데이터 접근은 차단된 상태.
      // 클레임·세션 회수만 실패 — 재시도가 필요함을 호출자에게 알린다.
      auditLog('demote_claims_or_revoke_failed', r.uid, id, {
        error: (claimErr as Error)?.message ?? String(claimErr),
      });
      res.status(500).json({ error: '강등은 반영되었으나 세션 회수에 실패했습니다. 다시 시도해주세요.' });
      return;
    }
    auditLog('demote', r.uid, id);

    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;
