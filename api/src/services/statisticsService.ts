// 통계 도메인 배럴 — 책임별 모듈로 분리하되 기존 import 경로(routes/statistics.ts)는 유지.
// 신규 코드는 각 모듈에서 직접 import 권장.
//  - statisticsPerformanceService: 사업(leaf)별 실적 집계 (분류별·연령대별·종합)
//  - statisticsClientService: 이용자 단건 통계·전체 회원 인구통계
//  - statisticsActivityService: 운영 활동 모니터링
//  - statisticsRosterService: 사업별 참여자 명단
export {
  resolveLeafCategories,
  getStatisticsByCategory,
  getStatisticsByAge,
  getPerformanceOverview,
} from './statisticsPerformanceService.js';
export type { LeafCategory } from './statisticsPerformanceService.js';
export { getStatisticsByClient, getMembersDemographics } from './statisticsClientService.js';
export { getActivityMonitor } from './statisticsActivityService.js';
export { getCategoryRoster } from './statisticsRosterService.js';
export type { CategoryRosterRow, CategoryRosterResult } from './statisticsRosterService.js';
