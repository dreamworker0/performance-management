/**
 * 화면 검색의 공용 비교 규칙 — 띄어쓰기와 대소문자를 가리지 않는다.
 *
 * "1인가구커뮤니티"로 찾아도 "1인가구 커뮤니티"가 걸려야 한다(현장 요청, 2026-10).
 * 메뉴마다 `toLowerCase().includes()`를 따로 쓰다 보니 사업 관리만 띄어쓰기를 무시하고
 * 나머지는 글자 그대로 비교했다. 화면에서 거르는 검색은 전부 이 함수를 쓴다.
 * 서버(DB)에서 거르는 검색은 api/src/lib/spacelessSearch.ts가 같은 규칙을 맡는다.
 */

/** 검색 비교용 정규화 — 공백을 모두 지우고 소문자로 바꾼다. */
export function normalizeForSearch(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, '').toLowerCase();
}

/**
 * 값들 중 하나라도 검색어를 포함하면 true. 검색어가 비어 있으면(공백뿐이어도) 전부 통과.
 */
export function matchesSearch(query: string | null | undefined, ...values: Array<string | null | undefined>): boolean {
  const q = normalizeForSearch(query);
  if (!q) return true;
  return values.some((v) => normalizeForSearch(v).includes(q));
}
