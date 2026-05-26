/**
 * Kakao 로컬 API — 주소 검색
 *
 * 도로명·지번 어느 쪽 입력이든 표준화된 주소와 함께 행정동(region_3depth_h_name)을 돌려준다.
 * 행정안전부 주소 API는 법정동만 반환하므로, 행정동까지 한 번에 받기 위해 Kakao를 사용.
 *
 * 문서: https://developers.kakao.com/docs/latest/ko/local/dev-guide#address-coord
 * 무료 한도: 30만건/일
 */

const KAKAO_API_URL = 'https://dapi.kakao.com/v2/local/search/address.json';

export interface KakaoAddressDocument {
  // 행정동 정보 ("주안3동" 등)
  region_3depth_h_name: string;
  // 법정동 정보 ("주안동" 등)
  region_3depth_name: string;
  region_2depth_name: string; // 시군구 ("미추홀구")
  region_1depth_name: string; // 시도 ("인천")
  // 도로명·지번 풀 텍스트
  address_name: string;
  road_address?: {
    address_name: string;
    region_3depth_h_name: string;
  } | null;
  address?: {
    address_name: string;
    region_3depth_h_name: string;
  } | null;
}

interface KakaoResponse {
  documents: KakaoAddressDocument[];
  meta: { total_count: number; pageable_count: number; is_end: boolean };
}

export class KakaoApiKeyMissingError extends Error {
  constructor() {
    super('KAKAO_REST_API_KEY 환경변수가 설정되지 않았습니다.');
    this.name = 'KakaoApiKeyMissingError';
  }
}

export class KakaoApiAuthError extends Error {
  constructor(detail: string) {
    super(`Kakao API 인증 실패: ${detail}`);
    this.name = 'KakaoApiAuthError';
  }
}

export interface ResolvedAddress {
  // 행정동명 (예: "주안3동"). 도로명/지번 우선순위로 선택.
  adminDongName: string | null;
  // 법정동명 (예: "주안동")
  legalDongName: string | null;
  sigungu: string | null; // "미추홀구"
  sido: string | null; // "인천광역시"
  // Kakao가 정규화한 풀 주소 (디버깅·표시용)
  normalizedAddress: string;
}

/**
 * 입력 주소를 Kakao가 인식하기 쉬운 형태로 정제한 후보를 만들어낸다.
 * 사용자는 보통 다음 같은 비표준 형태로 입력:
 *   "서울 강서구 강서로 68길 36(등촌주공1단지아파트) 110-509"
 *   "인천 미추홀구 주안동 100-1, 빌라명 201호"
 *   "부산 사상구 학장동 5-3 101동 502호"
 *
 * 전략 — 정제 강도를 단계별로 올려가며 후보 배열을 만들고, 호출자가 차례로 시도.
 * 끝 토큰 제거는 도로명 본번까지는 보존 (예: "강서로 68길 36"의 "36"은 유지).
 */
export function buildAddressCandidates(raw: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();
  const push = (s: string) => {
    const v = s.replace(/\s+/g, ' ').trim();
    if (v && !seen.has(v)) {
      seen.add(v);
      candidates.push(v);
    }
  };

  const original = raw.trim();
  push(original);

  // 1단계: 괄호(()/[]/{})와 내부 내용 제거
  const noBracket = original.replace(/[([{][^)\]}]*[)\]}]/g, ' ');
  push(noBracket);

  // 2단계: 콤마 이후 절단 — 한국 주소는 보통 콤마 뒤에 부속(층, 호수, 빌라명 등)
  const noTail = noBracket.split(',')[0] ?? noBracket;
  push(noTail);

  // 3단계: 끝에 붙은 동/호 표기 제거
  //   "110동 509호" / "B동 101호" / "509호" / "110-509" 같은 패턴.
  //   단, "강서로 68길 36" 같은 도로명 본번호 형태는 보존되도록 마지막 토큰만 검사.
  const dongHoStripped = noTail
    .replace(/\s+[A-Za-z]?\d{1,4}\s*동\s*\d{1,4}\s*호\s*$/u, '')
    .replace(/\s+\d{1,4}\s*동\s*$/u, '')
    .replace(/\s+\d{1,4}\s*호\s*$/u, '')
    // 끝의 "동-호수" 단독 (예: "...36 110-509")
    .replace(/\s+\d{1,4}-\d{1,4}\s*$/u, ' ');
  push(dongHoStripped);

  // 4단계: 더 끝까지 보수적 폴백 — 토큰 1개씩 끝에서 제거 (시도 횟수 제한)
  // 한국어 주소는 시도/시군구/읍면동/도로명·지번 본번 정도 4~6 토큰이면 인식되므로
  // 토큰 수가 5개 초과일 때만 끝 토큰을 1~2개 더 제거.
  const tokens = dongHoStripped.split(/\s+/).filter(Boolean);
  if (tokens.length > 5) {
    push(tokens.slice(0, -1).join(' '));
  }
  if (tokens.length > 6) {
    push(tokens.slice(0, -2).join(' '));
  }

  return candidates;
}

async function callKakao(query: string, apiKey: string): Promise<KakaoAddressDocument | null> {
  const url = `${KAKAO_API_URL}?query=${encodeURIComponent(query)}&size=1`;
  const res = await fetch(url, {
    headers: { Authorization: `KakaoAK ${apiKey}` },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 401 || res.status === 403) {
      throw new KakaoApiAuthError(body || res.statusText);
    }
    throw new Error(`Kakao API ${res.status}: ${body || res.statusText}`);
  }
  const data = (await res.json()) as KakaoResponse;
  return data.documents[0] ?? null;
}

/**
 * Kakao 로컬 API로 주소를 조회해 행정동까지 추출한다.
 * 비표준 주소도 받아주려고 여러 정제 후보를 차례로 시도한다.
 *
 * - 응답 없음: null 반환
 * - API 키 미설정: KakaoApiKeyMissingError 던짐
 * - 인증 실패: KakaoApiAuthError 던짐
 * - 기타 HTTP 오류: Error 던짐
 */
export async function resolveAddressToAdminDong(
  rawAddress: string,
): Promise<ResolvedAddress | null> {
  const apiKey = process.env.KAKAO_REST_API_KEY;
  if (!apiKey) throw new KakaoApiKeyMissingError();

  const trimmed = rawAddress.trim();
  if (!trimmed) return null;

  const candidates = buildAddressCandidates(trimmed);
  let doc: KakaoAddressDocument | null = null;
  for (const candidate of candidates) {
    doc = await callKakao(candidate, apiKey);
    if (doc) break;
  }
  if (!doc) return null;

  // road_address가 있으면 그쪽 행정동을 우선 (도로명 입력에서 더 정확).
  // 없으면 doc 자체의 region_3depth_h_name 사용.
  const adminDongName =
    doc.road_address?.region_3depth_h_name?.trim() ||
    doc.address?.region_3depth_h_name?.trim() ||
    doc.region_3depth_h_name?.trim() ||
    null;

  return {
    adminDongName: adminDongName || null,
    legalDongName: doc.region_3depth_name?.trim() || null,
    sigungu: doc.region_2depth_name?.trim() || null,
    sido: doc.region_1depth_name?.trim() || null,
    normalizedAddress: doc.address_name,
  };
}
