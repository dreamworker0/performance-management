import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireRole, type AuthenticatedRequest } from '../middleware/auth.js';
import { sendPushToOrgMembers, createInAppNotifications } from '../lib/notification.js';
import type { Request, Response, NextFunction } from 'express';
import { getLogger } from '../middleware/requestContext.js';
import {
  findNoticeSender,
  listActiveMemberIds,
  listMyNotifications,
  listMyUnreadNotifications,
  markMyNotificationRead,
  markAllMyNotificationsRead,
  deleteMyNotification,
} from '../services/notificationService.js';

// 알림 발송 — Functions sendAdminNotice 이관 (users 미러 제거, 2026-07-06).
// 멤버 조회·인앱 알림 모두 PG 정본(인앱 알림은 2026-10-16 Firestore notifications 에서 이관, A4).
const router = Router();

const NoticeSchema = z.object({
  title: z.string().trim().min(1).max(100),
  message: z.string().trim().min(1).max(1000),
});

// 스팸 방지: 사용자당 시간당 20회 (기존 Functions rate limit 파리티)
const noticeLimiter = rateLimit({
  windowMs: 60 * 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as unknown as AuthenticatedRequest).uid,
  message: { error: '공지 발송이 너무 많습니다. 잠시 후 다시 시도해주세요.' },
});

// ── 기관 전체 공지 (인앱 알림 + 푸시) ─────────────────────────────
router.post(
  '/admin-notice',
  // 기관 전체에 관리자 명의로 나가는 공지다. 'employee'가 들어 있어 일반 직원이
  // 발송할 수 있었고, 정작 프론트가 버튼을 그려 주는 teamLeader는 403이었다.
  requireRole('superAdmin', 'admin', 'teamLeader'),
  noticeLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
      const { title, message } = NoticeSchema.parse(req.body);

      const sender = await findNoticeSender(r.uid);
      const senderName = sender?.name || sender?.email || '관리자';

      const members = await listActiveMemberIds(r.organizationId);

      await createInAppNotifications(
        members.map((m) => m.id), 'admin_notice', title, `${senderName}: ${message}`, r.organizationId,
      );

      const pushed = await sendPushToOrgMembers(
        r.organizationId,
        { title: `공지: ${title}`, body: message },
        {},
        r.uid,
      );

      // 발신자는 이름 대신 uid로 기록 (로그 PII 최소화 — 추적성은 uid로 충분)
      getLogger(req).info(
        { event: 'admin_notice', organizationId: r.organizationId, title, by: r.uid, pushed },
        '기관 공지 발송',
      );
      res.json({ success: true, notified: members.length, pushed });
    } catch (err) { next(err); }
  },
);

// ── 내 인앱 알림 (알림 종) ─────────────────────────────────────────
// 본인 것만 다룬다 — 예전 Firestore rules(targetUid == 본인)와 같은 경계에 기관 격리를 더했다.
// 실시간 구독 대신 화면이 보일 때 /unread 를 폴링한다.
function myScope(req: Request, res: Response): { organizationId: string; uid: string } | null {
  const r = req as AuthenticatedRequest;
  if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return null; }
  return { organizationId: r.organizationId, uid: r.uid };
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    res.json(await listMyNotifications(me.organizationId, me.uid));
  } catch (err) { next(err); }
});

router.get('/unread', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    res.json(await listMyUnreadNotifications(me.organizationId, me.uid));
  } catch (err) { next(err); }
});

router.post('/read-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    res.json({ updated: await markAllMyNotificationsRead(me.organizationId, me.uid) });
  } catch (err) { next(err); }
});

router.patch('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    await markMyNotificationRead(me.organizationId, me.uid, req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    await deleteMyNotification(me.organizationId, me.uid, req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

export default router;
