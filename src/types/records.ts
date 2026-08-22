// 상담(Counseling) 도메인 타입.
//
// M3(20260523053452_m3_drop_legacy_models)에서 Program·Meal·Visit 모델이 DB에서 제거되면서
// 해당 타입과 API 클라이언트(lib/api/{programs,meals,visits}.ts)도 함께 정리했다.
// 실적 5유형은 types/performance.ts, 이 파일은 살아 있는 상담 도메인 전용이다.

export interface BaseRecord {
  id: string;
  organizationId: string;
  userId: string;
  date: string; // YYYY-MM-DD
  note?: string;
  createdAt: string;
  updatedAt: string;
  user?: { name: string };
}

// ── 상담 ─────────────────────────────────────────────────────────
export type CounselingType = 'INDIVIDUAL' | 'FAMILY' | 'GROUP' | 'CRISIS';
export type CounselingMethod = 'FACE_TO_FACE' | 'PHONE' | 'ONLINE' | 'VISIT';

export const COUNSELING_TYPE_LABEL: Record<CounselingType, string> = {
  INDIVIDUAL: '개인상담',
  FAMILY: '가족상담',
  GROUP: '집단상담',
  CRISIS: '위기상담',
};

export const COUNSELING_METHOD_LABEL: Record<CounselingMethod, string> = {
  FACE_TO_FACE: '대면',
  PHONE: '전화',
  ONLINE: '온라인',
  VISIT: '방문',
};

export interface CounselingRecord extends BaseRecord {
  type: CounselingType;
  method: CounselingMethod;
  clientCode?: string;
  durationMinutes?: number;
  content?: string;
  followUpRequired: boolean;
}

// ── 조회 파라미터 ────────────────────────────────────────────────
export interface DateRangeQuery {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
}
