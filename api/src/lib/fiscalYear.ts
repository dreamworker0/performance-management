// 회계연도 계산. 항상 양력 1월 시작(고정).
export function fiscalYearOf(date: Date): number {
  return date.getUTCFullYear();
}

export function currentFiscalYear(now: Date = new Date()): number {
  return fiscalYearOf(now);
}
