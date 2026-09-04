/**
 * 피드백 (Feedbacks) 타입 정의
 */
import type { FirestoreDoc, TimestampField } from './common';

export type FeedbackStatus = 'unread' | 'read' | 'resolved';

export interface Feedback extends FirestoreDoc {
    organizationId?: string;
    organizationName?: string;
    authorUid: string;
    authorName?: string;
    authorEmail?: string;
    userName?: string;
    userEmail?: string;
    category?: string;
    title?: string;
    content: string;
    imageUrls?: string[];
    message?: string; // FeedbackForm.tsx에서 사용하는 필드 대응
    status: FeedbackStatus;
    reply?: string;
    aiDraft?: string;
    aiMatchedFaqId?: string | null;
    aiMatchedFaqIndex?: number | null; // 하위 호환성 유지용 (기존 데이터)
    aiConfidence?: number;
    // 의견 도메인은 PG로 이관됐고(docs/FIRESTORE_BOUNDARY.md) API가 ISO 문자열을 내려준다.
    // 타입만 Firestore 시절 그대로였는데, useFeedbackManagement가 `: any`로 받고 있어
    // 어긋남이 드러나지 않았다. 읽기 경로(dateUtils.parseTimestampToDate)는 문자열을
    // 이미 처리하므로 동작은 그대로다 — 타입을 실제 데이터에 맞춘다.
    repliedAt?: TimestampField | string;
    repliedBy?: 'superAdmin';
    createdAt?: TimestampField | string;
}

export interface CreateFeedbackData {
    message: string;
    imageUrls: string[];
    userEmail: string;
    userName: string;
    organizationId: string;
    authorUid: string;
    type?: string;
}
