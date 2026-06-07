/**
 * 식단 운영일지 (MealServiceLog) 타입 정의
 * 영양사가 스마트폰으로 입력하는 일일 급식 운영 기록
 */
import type { FirestoreDoc } from './common';

export interface MealServiceLog extends FirestoreDoc {
    organizationId: string;
    categoryId: string;           // 연결된 사업 ID
    categoryName: string;         // 사업명 (스냅샷)
    date: string;                 // YYYY-MM-DD

    // 영양사 입력 항목
    menu: string;                 // 금일메뉴
    photoUrls: string[];          // 식단사진 URL (1장)
    personnel: string;            // 수행인력
    issues: string;               // 문제점 및 건의사항
    unreceivedReason: string;     // 도시락/밀반찬 미수령 사유
    notes: string;                // 기타사항

    // 메타
    createdById: string;
    createdByName: string;
    createdAt: string;
    updatedAt: string;
}

export type CreateMealServiceLogData = Omit<MealServiceLog, 'id' | 'createdAt' | 'updatedAt'>;
