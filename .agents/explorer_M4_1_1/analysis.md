# 렌더링 최적화(M4.1) 및 거대 컴포넌트 분석 보고서

## 1. Observation
- `src/components/admin/EmployeeManager.tsx` (585 lines), `src/components/admin/ClientBulkUploadModal.tsx` (650 lines) 등에서 `useMemo`, `useCallback`이 전혀 사용되지 않음을 확인했습니다.
- `src/hooks/useEmployeeManager.ts` 내에서 `unifiedList`와 `filteredUnifiedList` 배열이 매 렌더링마다 재생성되며, `handleDeleteEmployee` 등의 핸들러가 `useCallback`으로 감싸져 있지 않습니다.
- `src/components/admin/EmployeeManager.tsx`에서 이 배열을 `map`을 통해 순회하며 `<EmployeeListItem />` 렌더링 시 인라인 함수/비메모화된 핸들러를 Props로 전달하고 있습니다. `<EmployeeListItem />` 자체도 `React.memo`로 감싸져 있지 않습니다.
- 검색 결과 대상 디렉터리 내에 800줄 이상의 단일 파일(God Component)은 발견되지 않았으나, 500~650줄 사이의 비대화된 컴포넌트 4개가 존재합니다.
  - `ClientBulkUploadModal.tsx` (650줄)
  - `CategoryTreeHelpers.tsx` (600줄)
  - `EmployeeManager.tsx` (585줄)
  - `RecordBulkUploadModal.tsx` (555줄)

## 2. Logic Chain
1. 커스텀 훅(`useEmployeeManager`)에서 파생된 복잡한 배열(`filteredUnifiedList`)이 렌더링 시마다 새로 생성되면 참조값이 변경됩니다.
2. 부모 컴포넌트(`EmployeeManager`)가 리렌더링될 때마다 자식 컴포넌트(`EmployeeListItem`)로 전달되는 Props의 참조(객체, 함수)가 변경됩니다.
3. 자식 컴포넌트에 `React.memo` 처리가 되어 있지 않으므로, 부모의 상태(예: 검색어 입력)가 바뀔 때마다 화면에 보이는 모든 리스트 아이템이 불필요하게 전체 리렌더링됩니다.
4. 거대 컴포넌트(`ClientBulkUploadModal` 등) 내부에 과도한 로직과 UI 엘리먼트가 집중되어 있으면, 내부 작은 상태 하나가 변경되어도 600줄에 달하는 전체 DOM 트리의 재계산이 발생해 성능 병목으로 작용합니다.

## 3. Caveats
- 800줄을 초과하는 극단적인 God Component는 존재하지 않으므로, 강박적인 파일 분리보다는 "리스트 아이템의 최적화" 및 "비즈니스 로직(커스텀 훅)의 메모이제이션"에 초점을 두는 것이 실효성이 높습니다.
- 컴포넌트 내부에서만 쓰이는 단순 인라인 화살표 함수(네이티브 DOM 이벤트 용도)는 React의 이벤트 위임 덕에 큰 성능 저하를 일으키지 않으므로 최적화 우선순위에서 제외했습니다.

## 4. Conclusion
다음과 같은 구체적인 리팩토링 및 렌더링 최적화 조치를 권장합니다:
- **메모이제이션 적용**:
  - `useEmployeeManager.ts`: `unifiedList`, `filteredUnifiedList`에 `useMemo` 적용, 반환되는 이벤트 핸들러 함수들에 `useCallback` 적용.
  - `EmployeeListItem.tsx`: `export default React.memo(EmployeeListItem)` 처리.
  - `ClientListView.tsx`: 리스트 내부 항목을 `ClientListItem` 등으로 분리 후 `React.memo` 적용 및 핸들러 `useCallback` 전달.
- **거대 컴포넌트 분리 (500~600줄대)**:
  - `ClientBulkUploadModal.tsx`, `RecordBulkUploadModal.tsx`: 테이블/그리드 UI 부분을 별도의 프리뷰 컴포넌트(예: `ClientBulkPreviewTable`)로 분할하여 상태 변화 시 모달 전체가 렌더링되는 현상 방지.
  - `EmployeeManager.tsx`: 상단의 '직원 초대 섹션'을 `<EmployeeInvitePanel />`로 분리.

## 5. Verification Method
- 최적화 전후 성능 검증: Chrome DevTools의 Profiler를 켜고 `EmployeeManager`에서 검색어(searchQuery)를 타이핑할 때 `EmployeeListItem`의 렌더링이 발생하는지 횟수를 비교합니다 (최적화 후 렌더링 횟수 = 0이어야 함).
- `tsc --noEmit` 및 `npm run lint`로 분리된 파일과 추가된 Hook 간 의존성/타입 에러가 없는지 확인합니다.
