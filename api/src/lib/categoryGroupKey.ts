// 사업 분류 집계의 그룹 키 — 프론트엔드·백엔드 공용 정본(shared).
//
// 통계 화면은 대분류/중분류/소분류… 단계를 골라 실적을 접어서 본다. 그 "접는 기준"이
// 이 함수다. 원래는 프론트에만 있었는데, 2026-09-06 실인원 중복 집계를 고치면서
// **서버도 같은 기준으로 묶어야** 하게 됐다(실인원은 합이 아니라 합집합이라 서버가
// 계산해야 한다 — docs/plans/2026-09-06-field-feedback-4건.md).
//
// 두 벌로 두면 한쪽만 고쳐지는 날이 오고, 그때 화면의 행과 서버의 행이 어긋난다.
// 어긋나도 에러가 나지 않고 **숫자만 조용히 틀리는** 종류라 정본을 하나로 둔다.

/**
 * path 를 앞에서 depth 개 단계로 잘라 그룹 키를 만든다.
 *
 * @param path  리프 사업의 경로. 슬래시로 구분된다 (예: `총무팀/단해가족상담치료센터/놀이치료`).
 * @param depth 묶을 단계 수 (0 = 기관 전체 한 줄, 1 = 대분류, 2 = 중분류, …).
 * @param isLeafLevel 가장 깊은 단계를 보는 중이면 묶지 않고 경로 자체를 키로 쓴다.
 */
/** depth 0 의 그룹 키 — 사업을 나누지 않고 기관 전체를 한 줄로 본다. */
export const ORG_WIDE_GROUP_KEY = '기관 전체';

export function categoryGroupKey(path: string, depth: number, isLeafLevel: boolean): string {
    if (isLeafLevel) return path;
    // 사업을 나누지 않는 기준. 나이대별 화면에서 "기관별"(= 전체 나이 통계)로 쓴다.
    if (depth <= 0) return ORG_WIDE_GROUP_KEY;
    const parts = path.split('/').filter(Boolean);
    if (parts.length === 0) return '기타';
    return parts.slice(0, depth).join(' > ') || '기타';
}
