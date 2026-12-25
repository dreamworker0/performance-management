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

/** 기관 공지 — 알림 종에서 지워도 남는 원본 */
export interface OrgNotice {
    id: string;
    title: string;
    message: string;
    /** ISO 문자열 */
    createdAt: string;
    /** 보낸 사람 계정이 지워졌으면 null */
    senderName: string | null;
    /** 내가 받았는데 아직 읽지 않았다 */
    unread: boolean;
    /** 받은·읽은 인원 — 관리자·팀장에게만 온다. 보낸 사람은 세지 않는다 */
    recipientCount?: number;
    readCount?: number;
    /** 내가 보낸 공지 — 팀장은 이것만 지울 수 있다 */
    sentByMe?: boolean;
}

export interface OrgNoticePage {
    items: OrgNotice[];
    /** 다음 쪽이 없으면 null */
    nextCursor: string | null;
}

export interface NoticeReader {
    userId: string;
    name: string;
    /** 아직 읽지 않았으면 null */
    readAt: string | null;
}
