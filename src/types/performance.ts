export type RecordType = 'INDIVIDUAL' | 'ATTENDANCE' | 'AGGREGATE' | 'PARTNER' | 'STAFF';

export const RECORD_TYPE_LABEL: Record<RecordType, string> = {
  INDIVIDUAL: '개별',
  ATTENDANCE: '출석부 일괄',
  AGGREGATE: '인원·건수',
  PARTNER: '단체',
  STAFF: '직원',
};

export const RECORD_TYPE_DESC: Record<RecordType, string> = {
  INDIVIDUAL: '이용자 1명씩 입력',
  ATTENDANCE: '명단 기반 다수 체크',
  AGGREGATE: '캠페인·후원 등 대상자 식별 없음 (인원·건수 입력)',
  PARTNER: '협력 단체 + 참여 인원수',
  STAFF: '직원이 참여자인 실적 (직원 1명씩 입력)',
};

// 유형별 배지 색상 (Tailwind 클래스). 실적 유형을 한눈에 구분하는 공통 색 규약.
export const RECORD_TYPE_BADGE_CLASS: Record<RecordType, string> = {
  INDIVIDUAL: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
  ATTENDANCE: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
  AGGREGATE: 'bg-purple-50 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
  PARTNER: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
  STAFF: 'bg-rose-50 text-rose-600 dark:bg-rose-900/30 dark:text-rose-400',
};

export interface PerformanceRecord {
  id: string;
  organizationId: string;
  categoryId: string;
  date: string;
  session: number;
  recordType: RecordType;
  clientId: string | null;
  participantUserId: string | null;
  partnerId: string | null;
  headCount: number | null;
  freeMaleCount: number | null;
  freeFemaleCount: number | null;
  paidMaleCount: number | null;
  paidFemaleCount: number | null;
  /** 성별 미상 인원 — 칸이 생기기 전(2026-12) 실적에는 값이 없다. */
  freeUnknownCount?: number | null;
  paidUnknownCount?: number | null;
  extraValues: Record<string, string | number> | null;
  isPaid: boolean | null;
  note: string | null;
  createdById: string;
  createdAt: string;
  client?: {
    id: string;
    clientNumber: string;
    name: string;
    profile?: { gender: string | null; birthDate: string | null } | null;
  } | null;
  partner?: { id: string; name: string } | null;
  participant?: { id: string; name: string } | null;
  category?: { id: string; name: string; path: string };
  createdBy?: { id: string; name: string };
}

export interface Enrollment {
  id: string;
  categoryId: string;
  clientId: string;
  defaultIsPaid: boolean | null;
  note: string | null;
  createdAt: string;
  client: {
    id: string;
    clientNumber: string;
    name: string;
    status: 'active' | 'closed';
    profile: { gender: string | null; birthDate: string | null; phone: string | null } | null;
  };
  registeredBy: { id: string; name: string };
}

export interface AttendanceMatrix {
  year: number;
  month: number;
  daysInMonth: number;
  rows: Array<{
    client: { id: string; clientNumber: string; name: string };
    cells: (0 | 1)[];
    rowTotal: number;
  }>;
  colTotals: number[];
  grandTotal: number;
}

/* ─────────────────────────────────────────────────────────────
 * 직원교육 시간·구분 (2026-12 요청)
 * 기관이 교육 시간을 합산해 평가에 낸다. 새 열 없이 STAFF 실적의 extraValues 에 고정 키로 담는다.
 * 서버 검증(api/src/routes/performanceRecords.ts StaffEduExtrasSchema)과 키·범위가 같다.
 * ───────────────────────────────────────────────────────────── */
export const STAFF_EDU_KEYS = { hours: 'eduHours', topic: 'eduTopic' } as const;
export const STAFF_EDU_HOURS_MAX = 24;
export const STAFF_EDU_TOPIC_MAX = 50;

export interface StaffEduValues {
  eduHours?: number;
  eduTopic?: string;
}

/** 실적에서 교육 시간·구분을 꺼낸다. 없거나 모양이 다르면 null. */
export function readStaffEdu(extraValues: Record<string, string | number> | null | undefined): { hours: number | null; topic: string | null } {
  const h = extraValues?.[STAFF_EDU_KEYS.hours];
  const t = extraValues?.[STAFF_EDU_KEYS.topic];
  return {
    hours: typeof h === 'number' && Number.isFinite(h) ? h : null,
    topic: typeof t === 'string' && t.trim() ? t.trim() : null,
  };
}

/**
 * 화면 입력(문자열)을 교육 칸 값으로 바꾼다. 시간은 소수 첫째 자리로 반올림한다(1.5·1.4시간 등).
 * 잘못된 시간이면 { error }.
 */
export function parseStaffEdu(hoursInput: string, topicInput: string): { values: StaffEduValues } | { error: string } {
  const values: StaffEduValues = {};
  const h = hoursInput.trim();
  if (h !== '') {
    const n = Math.round(Number(h) * 10) / 10;
    if (!Number.isFinite(n) || n <= 0 || n > STAFF_EDU_HOURS_MAX) {
      return { error: '교육 시간은 0보다 크고 24시간 이하로 적어 주세요.' };
    }
    values.eduHours = n;
  }
  const t = topicInput.trim();
  if (t !== '') values.eduTopic = t.slice(0, STAFF_EDU_TOPIC_MAX);
  return { values };
}
