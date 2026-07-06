// 회계연도 계산 — 프론트엔드·백엔드 공용 정본(shared).
//
// 이 앱은 한국(KST, UTC+9, 서머타임 없음) 전용이므로 회계연도는 항상 "KST 달력연도"다.
// 런타임 타임존(브라우저 로컬 / Cloud Run UTC 컨테이너)과 무관하게 동일한 값을 내야
// 프론트와 백엔드가 어긋나지 않는다. 그래서 로컬/ UTC getFullYear에 의존하지 않고,
// 시각을 KST로 보정(+9h)한 뒤 연도를 읽는다.
//   - 과거: 프론트 getFullYear(로컬) vs 백엔드 getUTCFullYear(UTC)로 연초에 회계연도가 어긋남.
//   - 회계연도 시작월은 1월 고정.
//
// 정본은 shared/. 프론트는 src/lib/fiscalYear.ts가 이 파일을 재-export하고,
// 백엔드는 api/scripts/sync-faq.mjs가 api/src/lib/fiscalYear.ts로 복사한다(드리프트 방지).

const KST_OFFSET_MS = 9 * 60 * 60 * 1000; // UTC+9, DST 없음

export function fiscalYearOf(date: Date): number {
  return new Date(date.getTime() + KST_OFFSET_MS).getUTCFullYear();
}

export function currentFiscalYear(now: Date = new Date()): number {
  return fiscalYearOf(now);
}

export function fiscalYearLabel(year: number): string {
  return `${year}년`;
}
