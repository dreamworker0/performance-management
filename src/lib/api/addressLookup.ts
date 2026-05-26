import { apiFetch } from './client';

export interface AddressLookupResult {
  kakao: {
    adminDongName: string; // 행정동명 (예: "주안3동")
    legalDongName: string | null;
    sigungu: string | null;
    sido: string | null;
    normalizedAddress: string;
  } | null;
  masterMatch: { id: string; name: string } | null;
}

/**
 * 주소로 행정동을 조회한다. Kakao 로컬 API → 기관 AdminDistrict 마스터 매칭.
 * - 응답에 행정동이 없으면 kakao: null
 * - 마스터에 같은 이름이 없으면 masterMatch: null (이름만 받아옴)
 */
export function lookupAdminDistrict(address: string): Promise<AddressLookupResult> {
  return apiFetch(`/address/lookup-district?address=${encodeURIComponent(address)}`);
}
