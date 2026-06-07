import type { AdminDistrict, IncomeBracket, DisabilityType } from './master';

export type Gender = 'male' | 'female' | 'other';
export const GENDER_LABEL: Record<Gender, string> = {
  male: '남',
  female: '여',
  other: '기타',
};

export type ClientStatus = 'active' | 'closed';
export const CLIENT_STATUS_LABEL: Record<ClientStatus, string> = {
  active: '활성',
  closed: '종결',
};

export interface ClientListItem {
  id: string;
  clientNumber: string;
  name: string;
  status: ClientStatus;
  closedAt: string | null;
  createdAt: string;
  profile: {
    gender: Gender | null;
    birthDate: string | null;
    phone: string | null;
    adminDistrict?: Pick<AdminDistrict, 'id' | 'name'> | null;
    incomeBracket?: Pick<IncomeBracket, 'id' | 'name'> | null;
  } | null;
}

export interface ClientProfile {
  clientId: string;
  gender: Gender | null;
  birthDate: string | null; // ISO date
  phone: string | null;
  address: string | null;
  adminDistrictId: string | null;
  incomeBracketId: string | null;
  hasDisability: boolean;
  note: string | null;
  // 기관별 커스텀 필드 값. key는 Organization.clientExtraFieldsDef의 key와 동일.
  extraValues: Record<string, string | number> | null;
  adminDistrict: Pick<AdminDistrict, 'id' | 'name'> | null;
  incomeBracket: Pick<IncomeBracket, 'id' | 'name'> | null;
}

// 기관 단위 이용자 프로필 커스텀 필드 정의.
export type ClientExtraFieldType = 'text' | 'number' | 'date' | 'select' | 'textarea';

export interface ClientExtraFieldDef {
  key: string; // 영문/숫자/_ 만, 영문 시작
  label: string;
  type: ClientExtraFieldType;
  options?: string[]; // select일 때 필수
  required?: boolean;
  analyze?: boolean; // 통계에 분포로 표시 (select/number/date 만 허용)
  bucketSize?: number; // number 전용 구간 폭(예: 10 → 0~9,10~19). 없거나 0이면 값 그대로
  dateGranularity?: 'year' | 'month'; // date 전용 묶음 단위. 기본 'year'
}

export interface ClientDisabilityEntry {
  clientId: string;
  disabilityTypeId: string;
  disabilityType: Pick<DisabilityType, 'id' | 'name'>;
}

export type ClientStatusAction = 'close' | 'reactivate';

export interface ClientStatusChange {
  id: string;
  action: ClientStatusAction;
  reason: string | null;
  createdAt: string;
  user: { id: string; name: string } | null;
}

export interface ClientDetail {
  id: string;
  clientNumber: string;
  name: string;
  status: ClientStatus;
  closedAt: string | null;
  closureReason: string | null;
  createdAt: string;
  updatedAt: string;
  profile: ClientProfile | null;
  disabilities: ClientDisabilityEntry[];
  statusChanges: ClientStatusChange[];
}

export interface CreateClientInput {
  name: string;
  clientNumber?: string; // 비우면 서버가 8자리 영숫자 자동 생성
}

export interface ProfileUpdateInput {
  gender?: Gender | null;
  birthDate?: string | null;
  phone?: string | null;
  address?: string | null;
  adminDistrictId?: string | null;
  // 행정동 이름 직접 지정 (서버가 마스터에서 찾거나 자동 생성). adminDistrictId보다 우선.
  adminDistrictName?: string | null;
  incomeBracketId?: string | null;
  hasDisability?: boolean;
  note?: string | null;
  // null로 보내면 전체 비움. 빈 객체도 동일하게 처리(서버에서 정규화 후 비면 null 저장).
  extraValues?: Record<string, string | number | null> | null;
}

// 만 나이 계산
export function computeAge(birthDate: string | null | undefined, refDate = new Date()): number | null {
  if (!birthDate) return null;
  const bd = new Date(birthDate);
  if (Number.isNaN(bd.getTime())) return null;
  let age = refDate.getFullYear() - bd.getFullYear();
  const m = refDate.getMonth() - bd.getMonth();
  if (m < 0 || (m === 0 && refDate.getDate() < bd.getDate())) age--;
  return age;
}
