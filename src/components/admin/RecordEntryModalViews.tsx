// 실적 입력 모달 내부 뷰 모음 — 배럴(re-export).
// 실제 구현은 컨텍스트(통합 검색·단체·이용자·직원·유형 선택)별 파일에 분리되어 있다.
// (D20: 단일 파일 800줄 초과 방지)
export { UnifiedSearchView } from './RecordEntryUnifiedSearchView';
export { PartnerCategoryPickView, PartnerRecordPanel } from './RecordEntryPartnerViews';
export { ClientCategoryPickView, ClientIndividualPanel } from './RecordEntryClientViews';
export { StaffCategoryPickView, StaffSingleRecordPanel } from './RecordEntryStaffViews';
export { RecordEntryPanel } from './RecordEntryPanel';
