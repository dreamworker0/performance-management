export interface MasterItem {
  id: string;
  organizationId: string;
  name: string;
}

export interface IncomeBracket extends MasterItem {
  order: number;
}

export type AdminDistrict = MasterItem;
export type DisabilityType = MasterItem;
export type PartnerType = MasterItem;

export type MasterKind = 'districts' | 'disability-types' | 'income-brackets' | 'partner-types' | 'teams';

export const MASTER_KIND_LABEL: Record<MasterKind, string> = {
  'districts': '행정동',
  'disability-types': '장애유형',
  'income-brackets': '소득구분',
  'partner-types': '단체유형',
  'teams': '팀',
};
