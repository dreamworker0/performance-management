import { Router } from 'express';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { requireRole, type AuthenticatedRequest, type Role } from '../middleware/auth.js';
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
import { recordAudit, AuditAction } from '../services/auditLogService.js';
import {
  createNotice, deleteNotice, deleteSentNotice, listOrgNotices, listMyNotices, listNoticeReaders,
  markMyNoticeRead, markMyRecentNoticesRead,
} from '../services/noticeService.js';

// 알림 발송 — Functions sendAdminNotice 이관 (users 미러 제거, 2026-07-06).
// 멤버 조회·인앱 알림 모두 PG 정본(인앱 알림은 2026-10-16 Firestore notifications 에서 이관, A4).
const router = Router();

/** 공지를 보내고, 기관의 모든 공지와 읽은 사람을 볼 수 있는 역할 */
const NOTICE_MANAGER_ROLES: Role[] = ['superAdmin', 'admin', 'teamLeader'];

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
  requireRole(...NOTICE_MANAGER_ROLES),
  noticeLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const r = req as AuthenticatedRequest;
      if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
      const { title, message } = NoticeSchema.parse(req.body);

      const sender = await findNoticeSender(r.uid);
      const senderName = sender?.name || sender?.email || '관리자';

      const members = await listActiveMemberIds(r.organizationId);

      // 원본을 먼저 남긴다 — 저장에 실패하면 아무에게도 보내지 않는다.
      // 보낸 사람이 users 표에 없으면 비워 둔다(FK) — 발송까지 막히지 않게.
      const notice = await createNotice(
        r.organizationId, sender ? r.uid : null, { title, message },
        members.map((m) => m.id).filter((id) => id !== r.uid),
      );

      try {
        await createInAppNotifications(
          members.map((m) => m.id), 'admin_notice', title, `${senderName}: ${message}`, r.organizationId,
        );
      } catch (err) {
        // 알림이 안 갔으면 원본도 거둔다 — 다시 보낼 때 같은 공지가 두 번 남지 않게.
        await deleteNotice(r.organizationId, notice.id).catch((cleanupErr: unknown) => {
          getLogger(req).error({ event: 'admin_notice_cleanup_failed', noticeId: notice.id, err: cleanupErr }, '공지 원본 정리 실패');
        });
        throw err;
      }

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

// ── 공지 모아보기 ─────────────────────────────────────────────────
const NoticeListQuery = z.object({ cursor: z.string().min(1).max(64).optional() });

/** 관리자·팀장은 기관의 모든 공지와 읽은 인원을, 나머지는 본인이 받은 공지만 본다. */
router.get('/notices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    const { cursor } = NoticeListQuery.parse(req.query);
    const canManage = NOTICE_MANAGER_ROLES.includes((req as AuthenticatedRequest).role);
    res.json(canManage
      ? await listOrgNotices(me.organizationId, me.uid, cursor)
      : await listMyNotices(me.organizationId, me.uid, cursor));
  } catch (err) { next(err); }
});

/** 누가 읽었는지 — 관리자·팀장만 */
router.get('/notices/:id/readers', requireRole(...NOTICE_MANAGER_ROLES), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    res.json(await listNoticeReaders(me.organizationId, req.params.id as string));
  } catch (err) { next(err); }
});

/** 보낸 공지 삭제 — 관리자는 모두, 팀장은 본인이 보낸 것만. 되돌릴 수 없다. */
router.delete('/notices/:id', requireRole(...NOTICE_MANAGER_ROLES), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    const noticeId = req.params.id as string;
    const ownOnly = (req as AuthenticatedRequest).role === 'teamLeader';
    const deleted = await deleteSentNotice(me.organizationId, noticeId, ownOnly ? me.uid : undefined);
    // 제목·내용은 남기지 않는다 — 이용자 이름이 들어 있을 수 있다.
    await recordAudit({
      organizationId: me.organizationId,
      action: AuditAction.NOTICE_DELETE,
      actorUid: me.uid,
      targetType: 'OrgNotice',
      targetId: noticeId,
      targetCount: 1,
      metadata: {
        sentAt: deleted.sentAt.toISOString(),
        recipientCount: deleted.recipientCount,
        sentByActor: deleted.senderUid === me.uid,
      },
    });
    getLogger(req).info(
      { event: 'admin_notice_deleted', organizationId: me.organizationId, noticeId, by: me.uid },
      '기관 공지 삭제',
    );
    res.status(204).end();
  } catch (err) { next(err); }
});

/** 목록에서 펼쳐 읽음. 이미 읽었거나 내가 받은 것이 아니면 아무 일도 없다 — 존재를 알려 주지 않는다. */
router.post('/notices/:id/read', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const me = myScope(req, res); if (!me) return;
    await markMyNoticeRead(me.organizationId, me.uid, req.params.id as string);
    res.status(204).end();
  } catch (err) { next(err); }
});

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
    const updated = await markAllMyNotificationsRead(me.organizationId, me.uid);
    // 종은 공지 전문을 보여 주므로 공지도 읽은 것으로 친다.
    await markMyRecentNoticesRead(me.organizationId, me.uid);
    res.json({ updated });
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
