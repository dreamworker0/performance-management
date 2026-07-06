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
