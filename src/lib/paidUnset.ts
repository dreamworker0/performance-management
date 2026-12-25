/**
 * 통계 표의 "미지정"(유료/무료를 정하지 않은 실적) 칸.
 *
 * 예전에는 무료에 섞어 셌다(~2026-12-25). 서버가 따로 보내 주며, 예전 서버 응답에는 없어
 * 옵셔널로 둔다(배포 순서 무관). 칸은 미지정이 있을 때만 보인다 — 유료/무료를 모두 정한
 * 기관의 표와 보고서는 모양이 그대로다.
 */
export interface UnsetFigures {
  uniqueUnsetMale?: number;
  uniqueUnsetFemale?: number;
  totalUnsetMale?: number;
  totalUnsetFemale?: number;
}

/** 미지정 연인원(남+여). */
export function unsetVisits(f: UnsetFigures): number {
  return (f.totalUnsetMale ?? 0) + (f.totalUnsetFemale ?? 0);
}

/** 표에 미지정 칸을 그릴지. 한 줄이라도 있으면 그린다. */
export function hasUnset(rows: UnsetFigures[]): boolean {
  return rows.some((r) => unsetVisits(r) > 0);
}

/** 소계 — 다른 칸과 같은 방식으로 행을 더한다. */
export function sumUnset(rows: UnsetFigures[]): Required<UnsetFigures> {
  const sum = (key: keyof UnsetFigures) => rows.reduce((s, r) => s + (r[key] ?? 0), 0);
  return {
    uniqueUnsetMale: sum('uniqueUnsetMale'),
    uniqueUnsetFemale: sum('uniqueUnsetFemale'),
    totalUnsetMale: sum('totalUnsetMale'),
    totalUnsetFemale: sum('totalUnsetFemale'),
  };
}
