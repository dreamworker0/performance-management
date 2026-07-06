import { apiFetch } from './client';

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
