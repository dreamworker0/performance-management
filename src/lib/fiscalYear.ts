// 회계연도 계산 (프론트엔드용). 백엔드의 api/src/lib/fiscalYear.ts와 동일 로직.
// 항상 양력 1월 시작 고정.
export function fiscalYearOf(date: Date): number {
  return date.getFullYear();
}

export function currentFiscalYear(now: Date = new Date()): number {
  return fiscalYearOf(now);
}

export function fiscalYearLabel(year: number): string {
  return `${year}년`;
}
