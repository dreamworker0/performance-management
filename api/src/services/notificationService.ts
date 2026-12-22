import { prisma } from '../lib/prisma.js';

/**
 * 기관 공지 발송(routes/notifications.ts)이 쓰는 조회.
 *
 * 라우트는 게이트·파싱·호출·응답만 하고 DB 접근은 여기 모인다. 2026-09-25 라우터
 * 계층 정리에서 옮겼고 쿼리는 무변경이다. 발송 자체(인앱·FCM)는 lib/notification.ts 다.
 * 멤버 조회는 PG 정본(users 미러 제거, 2026-07-06).
 */

/** 발신자 표시 정보 — 로그인한 본인을 자기 uid 로 조회한다. */
export async function findNoticeSender(uid: string) {
  return prisma.user.findUnique({
    where: { id: uid },
    select: { name: true, email: true },
  });
}

/** 공지를 받을 기관의 활성 멤버 id 목록. */
export async function listActiveMemberIds(organizationId: string) {
  return prisma.user.findMany({
    where: { organizationId, status: 'active' },
    select: { id: true },
  });
}

// ── 인앱 알림 (알림 종) ─────────────────────────────────────────
// 2026-10-16 Firestore notifications 에서 옮겼다(Firestore 종결 A4). 만드는 쪽은
// lib/notification.ts(createInAppNotification[s])이고, 여기는 받는 사람 본인의 조회·읽음·삭제다.
// 예전 rules 와 같은 경계: 본인(targetUid) 것만 — 여기에 기관(organizationId)까지 건다.

/** 알림 종이 받는 모양 — createdAt 은 ISO 문자열 */
const NOTIFICATION_SELECT = {
  id: true, type: true, title: true, message: true, read: true, createdAt: true,
} as const;

/** 최근 알림(읽음 포함) — 종을 열었을 때의 목록 */
export async function listMyNotifications(organizationId: string, uid: string, limit = 20) {
  return prisma.inAppNotification.findMany({
    where: { organizationId, targetUid: uid },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: NOTIFICATION_SELECT,
  });
}

/** 읽지 않은 알림 — 종의 숫자 배지. 예전 onSnapshot 구독과 같은 10건 */
export async function listMyUnreadNotifications(organizationId: string, uid: string, limit = 10) {
  return prisma.inAppNotification.findMany({
    where: { organizationId, targetUid: uid, read: false },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: NOTIFICATION_SELECT,
  });
}

/** 하나 읽음 처리. 남의 알림·없는 알림은 404(존재를 알려 주지 않는다) */
export async function markMyNotificationRead(organizationId: string, uid: string, id: string) {
  const { count } = await prisma.inAppNotification.updateMany({
    where: { id, organizationId, targetUid: uid },
    data: { read: true },
  });
  if (count === 0) throw { status: 404, message: '알림을 찾을 수 없습니다.' };
}

/** 내 알림 전부 읽음 — 종을 열면 배지를 없앤다. 바뀐 건수를 돌려준다 */
export async function markAllMyNotificationsRead(organizationId: string, uid: string) {
  const { count } = await prisma.inAppNotification.updateMany({
    where: { organizationId, targetUid: uid, read: false },
    data: { read: true },
  });
  return count;
}

/** 하나 삭제. 남의 알림·없는 알림은 404 */
export async function deleteMyNotification(organizationId: string, uid: string, id: string) {
  const { count } = await prisma.inAppNotification.deleteMany({
    where: { id, organizationId, targetUid: uid },
  });
  if (count === 0) throw { status: 404, message: '알림을 찾을 수 없습니다.' };
}
