import type { PartnerType } from './master';

export type PartnerTypeRef = Pick<PartnerType, 'id' | 'name'>;

export interface Partner {
  id: string;
  organizationId: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  /** 단체유형 — 한 단체가 상가·후원처·자원봉사단체를 겸할 수 있다(2026-10-10~). 이름순. */
  partnerTypes: PartnerTypeRef[];
}

export interface CreatePartnerInput {
  name: string;
  partnerTypeIds: string[];
  contactName?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

export interface UpdatePartnerInput {
  name?: string;
  partnerTypeIds?: string[];
  contactName?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

/** 단체 병합 미리보기·결과 (api/src/services/partnerMergeService.ts 와 같은 모양) */
export interface PartnerMergePlan {
  keepId: string;
  mergeId: string;
  keepName: string;
  mergeName: string;
  performanceRecordsMoved: number;
  performanceRecordsDropped: number;
  typesAdded: PartnerTypeRef[];
  fieldsFilled: string[];
}

/** 유형 이름을 한 줄로 — "상가(공항동) · 후원처" */
export function partnerTypeNames(p: Pick<Partner, 'partnerTypes'>): string {
  return p.partnerTypes.map((t) => t.name).join(' · ');
}
