import { apiFetch } from './client';
import type { Notification, NoticeReader, OrgNoticePage } from '../../types/notification';

// 기관 전체 공지 발송 (인앱 알림 + 푸시) — 서버가 PG 멤버 조회·발송을 처리한다.
// (과거 Functions sendAdminNotice 호출 — users 미러 제거로 REST 전환, 2026-07-06)
export function sendAdminNotice(
  title: string,
  message: string,
): Promise<{ success: boolean; notified: number; pushed: number }> {
  return apiFetch('/notifications/admin-notice', {
    method: 'POST',
    body: JSON.stringify({ title, message }),
  });
}

// ── 공지 모아보기 ─────────────────────────────────────────────────
// 읽음 상태가 바로 바뀌므로 조회는 캐시를 쓰지 않는다.

/** 공지 20건씩, 최신순. 관리자·팀장은 기관 전체, 나머지는 받은 공지만 온다 */
export function getNotices(cursor?: string): Promise<OrgNoticePage> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return apiFetch(`/notifications/notices${query}`, { cachePolicy: 'network-only' });
}

/** 공지를 받은 사람과 읽은 시각 (관리자·팀장 전용) */
export function getNoticeReaders(id: string): Promise<NoticeReader[]> {
  return apiFetch(`/notifications/notices/${encodeURIComponent(id)}/readers`, { cachePolicy: 'network-only' });
}

export function markNoticeRead(id: string): Promise<void> {
  return apiFetch(`/notifications/notices/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

/** 보낸 공지 삭제 — 직원의 공지 목록과 알림 종에서도 사라진다. 되돌릴 수 없다 */
export function deleteNotice(id: string): Promise<void> {
  return apiFetch(`/notifications/notices/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ── 내 인앱 알림 (알림 종) ─────────────────────────────────────────
// 2026-10-16 Firestore notifications 에서 PG 로 옮겼다(Firestore 종결 A4). 예전 실시간 구독
// (onSnapshot) 대신 알림 종이 화면이 보일 때 미읽음을 폴링한다. 폴링은 매번 서버 값을 봐야 해서
// 조회 둘 다 캐시를 쓰지 않는다(network-only) — 기본 정책이면 5분 동안 캐시가 답한다.

/** 최근 알림 20건(읽음 포함) — 종을 열었을 때 */
export function getNotifications(): Promise<Notification[]> {
  return apiFetch('/notifications', { cachePolicy: 'network-only' });
}

/** 읽지 않은 알림 10건 — 숫자 배지 */
export function getUnreadNotifications(): Promise<Notification[]> {
  return apiFetch('/notifications/unread', { cachePolicy: 'network-only' });
}

export function markNotificationRead(id: string): Promise<void> {
  return apiFetch(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
}

/** 내 미읽음 전부 읽음 — 종을 열면 배지를 없앤다 */
export function markAllNotificationsRead(): Promise<{ updated: number }> {
  return apiFetch('/notifications/read-all', { method: 'POST' });
}

export function deleteNotification(id: string): Promise<void> {
  return apiFetch(`/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
