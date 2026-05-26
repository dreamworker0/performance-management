import type { PartnerType } from './master';

export interface Partner {
  id: string;
  organizationId: string;
  partnerTypeId: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  partnerType: Pick<PartnerType, 'id' | 'name'>;
}

export interface CreatePartnerInput {
  name: string;
  partnerTypeId: string;
  contactName?: string | null;
  phone?: string | null;
  isActive?: boolean;
}

export interface UpdatePartnerInput {
  name?: string;
  partnerTypeId?: string;
  contactName?: string | null;
  phone?: string | null;
  isActive?: boolean;
}
