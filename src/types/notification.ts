/**
 * 알림 (Notifications) 타입 정의
 *
 * 2026-10-16 Firestore notifications 에서 PG in_app_notifications 로 옮겼다(Firestore 종결 A4).
 * 서버(/api/notifications)는 본인 것만 주므로 받는 사람(targetUid)은 싣지 않는다.
 */
export interface Notification {
    id: string;
    /** admin_notice · feedback_reply 등 */
    type?: string;
    title: string;
    message: string;
    read: boolean;
    /** ISO 문자열 */
    createdAt: string;
}
