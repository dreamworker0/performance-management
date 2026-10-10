import { apiFetch } from './client';
import type {
  Partner,
  PartnerTypeRef,
  PartnerMergePlan,
  CreatePartnerInput,
  UpdatePartnerInput,
} from '../../types/partner';

export interface ListPartnersParams {
  isActive?: boolean;
  search?: string;
}

/**
 * 서버 응답을 화면 모양으로 맞춘다.
 *
 * 단체 유형이 여러 개가 되면서(2026-10-10) 응답에 `partnerTypes`가 생겼다. Hosting과 Cloud Run은
 * 따로 배포돼 한동안 새 화면이 옛 API(`partnerType` 하나만 준다)를 부를 수 있다 — 그때도
 * 화면이 깨지지 않게 하나짜리를 배열로 감싼다.
 */
type RawPartner = Omit<Partner, 'partnerTypes'> & {
  partnerTypes?: PartnerTypeRef[];
  partnerType?: PartnerTypeRef | null;
  partnerTypeId?: string | null;
};

function normalizePartner(raw: RawPartner): Partner {
  const { partnerTypes, partnerType, partnerTypeId: _legacy, ...rest } = raw;
  return { ...rest, partnerTypes: partnerTypes ?? (partnerType ? [partnerType] : []) };
}

/** 옛 API는 `partnerTypeId` 하나만 읽는다 — 첫 유형을 함께 실어 보낸다(새 API는 무시한다). */
function withLegacyTypeId<T extends { partnerTypeIds?: string[] }>(data: T) {
  return data.partnerTypeIds ? { ...data, partnerTypeId: data.partnerTypeIds[0] } : data;
}

export async function getPartners(params: ListPartnersParams = {}): Promise<Partner[]> {
  const q = new URLSearchParams();
  if (params.isActive !== undefined) q.set('isActive', String(params.isActive));
  if (params.search) q.set('search', params.search);
  const qs = q.toString();
  const rows = await apiFetch<RawPartner[]>(`/partners${qs ? `?${qs}` : ''}`);
  return rows.map(normalizePartner);
}

export async function getPartner(id: string): Promise<Partner> {
  return normalizePartner(await apiFetch<RawPartner>(`/partners/${id}`));
}

export async function createPartner(data: CreatePartnerInput): Promise<Partner> {
  const raw = await apiFetch<RawPartner>('/partners', { method: 'POST', body: JSON.stringify(withLegacyTypeId(data)) });
  return normalizePartner(raw);
}

export async function updatePartner(id: string, data: UpdatePartnerInput): Promise<Partner> {
  const raw = await apiFetch<RawPartner>(`/partners/${id}`, { method: 'PATCH', body: JSON.stringify(withLegacyTypeId(data)) });
  return normalizePartner(raw);
}

export function deletePartner(id: string): Promise<void> {
  return apiFetch(`/partners/${id}`, { method: 'DELETE' });
}

// 단체 병합 — 유형마다 따로 등록해 둔 같은 단체를 하나로 합친다.
// 되돌리기 어려우므로 미리보기(previewPartnerMerge)를 먼저 보여주고 확인을 받은 뒤 실행한다.
export function previewPartnerMerge(input: { keepId: string; mergeId: string }): Promise<PartnerMergePlan> {
  return apiFetch('/partners/merge/preview', { method: 'POST', body: JSON.stringify(input) });
}

export function mergePartners(input: { keepId: string; mergeId: string }): Promise<PartnerMergePlan> {
  return apiFetch('/partners/merge', { method: 'POST', body: JSON.stringify(input) });
}
