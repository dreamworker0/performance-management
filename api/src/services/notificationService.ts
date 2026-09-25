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
