/**
 * 단체 유형 이름을 한 칸에 적는다 — "상가(공항동) · 후원처".
 *
 * 단체에 유형이 여러 개 붙으면서(2026-10-10~) 통계 명단·엑셀·일괄 등록 오류 문구처럼
 * 문자열 한 칸만 있는 자리에 쓴다. 이름순이라 어느 화면에서나 같은 순서로 보인다.
 */
export function joinPartnerTypeNames(types: { partnerType: { name: string } }[]): string | null {
  if (types.length === 0) return null;
  return types.map((t) => t.partnerType.name).sort((a, b) => a.localeCompare(b, 'ko')).join(' · ');
}
