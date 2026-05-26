---
name: api-query-minimization
description: Firestore/Cloud Run API 비용 절감 및 불필요한 네트워크 호출을 최소화하는 쿼리 최적화 가이드. 사용자가 "쿼리 최적화", "API 호출 줄이기", "느린 로딩", "비용 절감", "마스터 데이터 너무 많이 부른다" 등을 요청할 때 발동한다.
---

# 📉 Firestore API 비용 절감 및 쿼리 최적화 가이드 (D21 규칙)

이 가이드는 프로젝트의 데이터 로딩 성능을 최대로 높이고, 무분별한 Firestore/외부 API 읽기 요청을 방지하여 서버 성능 및 API 과금 비용을 최적화하기 위한 개발 표준입니다.

---

## 🚫 불필요한 API Fetching 방지 원칙

### 1. 사용되지 않는 데이터 선별 제거
* **진단**: 새로운 데이터 필드가 추가되거나 UI 레이아웃이 개편되는 과정에서, 기존에 로딩하던 상태 변수(State)가 코드 내에서 실제로 렌더링되거나 로직 분기에 쓰이는지 주기적으로 확인합니다.
* **조치**: 렌더링되지 않는 레거시 마스터 데이터 호출(예: 화면에는 주소 자동 완성 API만 쓰이는데, Firestore에서 행정동 목록 전체를 들고 오던 구조 등)은 `Promise.all` 및 상태 선언에서 완전히 소거합니다.

### 2. 관성적인 마스터 데이터의 `Promise.all` 묶음 방지
* **나쁜 예**:
  ```typescript
  // 사용하지도 않는 districts 데이터를 마스터 데이터 로딩 시 무조건 함께 fetch
  const [districts, incomes, disabilityTypes] = await Promise.all([
    getMasterItems<AdminDistrict>('districts'),
    getMasterItems<IncomeBracket>('income-brackets'),
    getMasterItems<DisabilityType>('disability-types'),
  ]);
  ```
* **좋은 예**:
  ```typescript
  // 컴포넌트 렌더링에 반드시 필요한 컬렉션만 정확히 한정하여 호출
  const [incomes, disabilityTypes] = await Promise.all([
    getMasterItems<IncomeBracket>('income-brackets'),
    getMasterItems<DisabilityType>('disability-types'),
  ]);
  ```

---

## 💡 성능 및 비용 최적화 체크리스트

1. **Lazy Loading 적용**: 화면에 바로 보이지 않는 데이터(예: 특정 모달을 열어야만 보이는 드롭다운의 마스터 데이터)는 컴포넌트 마운트 시 즉시 불러오지 않고, **모달이 열리는 시점(`isOpen === true`)에 지연 로딩**합니다.
2. **상태 불변성**: useEffect의 의존성 배열을 조밀하고 정확히 구성하여, 불필요한 상태 변경으로 컴포넌트가 재렌더링되며 API가 중복 호출되는 현상을 예방합니다.
3. **디바운스(Debounce) 적용**: 검색바 입력 시 글자가 타이핑될 때마다 실시간 쿼리를 날리지 않고, 최소 300ms의 디바운싱을 주어 최종 입력값으로만 1회 검색 쿼리를 날리도록 통제합니다.

---

## 🔍 자율 검사 및 클린업 요령

에이전트는 데이터 조회 함수나 마스터 로직을 수정할 때 다음 두 단계를 거쳐 자율 감사해야 합니다.
* **1단계**: "이 데이터가 JSX 마크업 안에서 바인딩되거나, API 페이로드 조합 시 직접 참조되고 있는가?"
* **2단계**: "아니라면, 백엔드/프론트엔드 전체에서 상태를 안전하게 선언 제거하고 호출 목록에서도 탈락시켰는가?"
