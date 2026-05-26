// ── 공통 ─────────────────────────────────────────────────────────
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

// ── 프로그램 ─────────────────────────────────────────────────────
export type ProgramCategory =
  | 'EDUCATION'
  | 'LEISURE'
  | 'REHABILITATION'
  | 'COUNSELING_GROUP'
  | 'OTHER';

export const PROGRAM_CATEGORY_LABEL: Record<ProgramCategory, string> = {
  EDUCATION: '교육',
  LEISURE: '여가·문화',
  REHABILITATION: '재활·치료',
  COUNSELING_GROUP: '집단상담',
  OTHER: '기타',
};

export interface Program {
  id: string;
  organizationId: string;
  name: string;
  category: ProgramCategory;
  targetGroup?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProgramRecord extends BaseRecord {
  programId: string;
  participantCount: number;
  sessionCount: number;
  program?: { name: string; category: ProgramCategory };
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

// ── 급식·식사 ────────────────────────────────────────────────────
export type MealType = 'DINING_HALL' | 'HOME_DELIVERY' | 'EMERGENCY';

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  DINING_HALL: '경로식당',
  HOME_DELIVERY: '도시락 배달',
  EMERGENCY: '긴급 식품 지원',
};

export interface MealRecord extends BaseRecord {
  type: MealType;
  count: number;
}

// ── 방문·재가 서비스 ─────────────────────────────────────────────
export type VisitServiceType =
  | 'HOME_CARE'
  | 'HOME_VISIT'
  | 'EMERGENCY_VISIT'
  | 'WELFARE_VISIT';

export const VISIT_SERVICE_LABEL: Record<VisitServiceType, string> = {
  HOME_CARE: '재가 돌봄',
  HOME_VISIT: '가정 방문',
  EMERGENCY_VISIT: '위기 가정 방문',
  WELFARE_VISIT: '복지관 방문',
};

export interface VisitRecord extends BaseRecord {
  serviceType: VisitServiceType;
  clientCount: number;
  visitCount: number;
  durationMinutes?: number;
}

// ── 조회 파라미터 ────────────────────────────────────────────────
export interface DateRangeQuery {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
}
