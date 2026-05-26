export type RecordType = 'INDIVIDUAL' | 'ATTENDANCE' | 'AGGREGATE' | 'PARTNER' | 'STAFF';

export const RECORD_TYPE_LABEL: Record<RecordType, string> = {
  INDIVIDUAL: '개별',
  ATTENDANCE: '출석부 일괄',
  AGGREGATE: '집계',
  PARTNER: '단체',
  STAFF: '직원',
};

export const RECORD_TYPE_DESC: Record<RecordType, string> = {
  INDIVIDUAL: '이용자 1명씩 입력',
  ATTENDANCE: '명단 기반 다수 체크',
  AGGREGATE: '캠페인·후원 등 식별 안 함 (4칸 + 메트릭)',
  PARTNER: '협력 단체 + 참여 인원수',
  STAFF: '직원 대상 사업 (isInternal 활성 사업만)',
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
