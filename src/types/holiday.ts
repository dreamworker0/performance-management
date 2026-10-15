/**
 * 기관 휴일 (Custom Holidays) 타입 정의
 * 정본: PG custom_holidays (2026-10-16 Firestore 에서 이관) — API 응답 모양이다
 */
export interface CustomHoliday {
    id: string;
    date: string;              // 'YYYY-MM-DD'
    name: string;
    createdAt?: string;
}
