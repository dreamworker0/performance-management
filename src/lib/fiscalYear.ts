// 회계연도 계산 (프론트엔드) — 정본 shared/fiscalYear.ts에서 재-export.
// 백엔드(api/src/lib/fiscalYear.ts)는 같은 정본을 sync 스크립트로 복사해 항상 동일 로직을 쓴다.
export { fiscalYearOf, currentFiscalYear, fiscalYearLabel } from '../../shared/fiscalYear';
