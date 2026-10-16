/**
 * 공통 타입
 *
 * 2026-10-16 Firestore 종결 A5 — 화면이 Firestore 를 더는 읽지 않아 firebase/firestore 의
 * Timestamp·FieldValue 를 걷어내고 같은 이름을 구조 타입으로 남겼다. 지금 날짜는 API 가
 * ISO 문자열로 준다. 변환은 lib/dateUtils.ts 의 parseTimestampToDate 가 형태를 가리지 않고 맡는다.
 */

/** toDate()를 안전하게 호출할 수 있는 Timestamp-like 인터페이스(예전 Firestore Timestamp 모양) */
export interface TimestampLike {
    toDate(): Date;
    seconds: number;
    nanoseconds: number;
}

/** 예전 Firestore Timestamp 또는 JS Date */
export type FirestoreTimestamp = TimestampLike | Date;

/** 날짜 칸 — API 의 ISO 문자열, Date, 예전 Timestamp 모양 */
export type TimestampField = FirestoreTimestamp | string;

/** 문서 기본 필드 (id는 서버·클라이언트에서 부여) */
export interface FirestoreDoc {
    id: string;
}
