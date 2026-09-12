---
name: api-query-minimization
description: Firestore/Cloud Run API 비용 절감 및 불필요한 네트워크 호출을 최소화하는 쿼리 최적화 가이드. 사용자가 "쿼리 최적화", "API 호출 줄이기", "느린 로딩", "비용 절감", "마스터 데이터 너무 많이 부른다", "Firestore Reads 줄이기", "쿼리 성능" 등을 요청할 때 발동한다.
---

# 📉 Firestore API 비용 절감 및 쿼리 최적화 가이드 (D21 규칙)

이 가이드는 프로젝트의 데이터 로딩 성능을 최대로 높이고, 무분별한 Firestore/외부 API 읽기 요청을 방지하여 서버 성능 및 API 과금 비용을 최적화하기 위한 개발 표준입니다.

---

## 🚫 불필요한 API Fetching 방지 원칙

### 1. 사용되지 않는 데이터 선별 제거
* **진단**: 새로운 데이터 필드가 추가되거나 UI 레이아웃이 개편되는 과정에서, 기존에 로딩하던 상태 변수(State)가 코드 내에서 실제로 렌더링되거나 로직 분기에 쓰이는지 주기적으로 확인합니다.
* **조치**: 렌더링되지 않는 레거시 마스터 데이터 호출(예: 화면에는 주소 자동 완성 API만 쓰이는데, 마스터 API `getMasterItems('districts')`로 행정동 목록 전체를 들고 오던 구조 등)은 `Promise.all` 및 상태 선언에서 완전히 소거합니다.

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

---

## 🛢️ 목록·집계 조회 성능 최적화 패턴

> 신규 도메인(실적·이용자·사업·단체)은 **Cloud Run API**(`src/lib/api/`)로만 조회한다. 아래 패턴은 API 기준이며, 레거시 Firestore(모듈 경유) 조회에도 같은 원칙이 적용된다.

### 1. 서버사이드 데이터 필터링 (가장 중요)

전체 데이터를 받아온 뒤 JavaScript `filter()`로 거르는 것은 **절대 금지**입니다. 서버가 모든 행을 조회·전송하게 되어 응답 지연과 DB 부하의 주범이 됩니다. 서버가 지원하는 쿼리 파라미터(`from`/`to`/`categoryId`/`search` 등)로 **서버에서 좁혀서** 받습니다.

**❌ Bad**
```typescript
// 전체 실적을 받아온 뒤 최근 1개월만 클라이언트에서 필터 → 서버가 모든 행을 조회·전송
const all = await getPerformanceRecords();
const recent = all.filter(r => r.date >= oneMonthAgo);
```

**✅ Good**
```typescript
// 서버에서 기간·사업으로 좁혀 필요한 만큼만 받는다
const recent = await getPerformanceRecords({
  from: oneMonthAgoStr,  // YYYY-MM-DD
  to: todayStr,
  categoryId,            // 특정 사업만
});
```

> 이용자 목록도 마찬가지 — `getClients({ search, status, page, limit })`로 검색·상태·페이지네이션을 서버에 위임한다. 레거시 Firestore 조회는 `where(...)` 절로 같은 효과를 낸다.

### 2. 필수 기간 제한 강제화

관리자 통계·현황판이라도 **최대 조회 기간을 강제**해야 합니다. 통계 API(`getCategoryStats`, `getPerformanceOverview`, `getActivityMonitor`)는 `from`/`to`가 **필수 인자**입니다 — 무한정 커버리지 쿼리는 만들지 않습니다.

### 3. 일괄 작업은 전용 일괄 엔드포인트로

여러 건을 등록·수정할 때 개별 함수를 반복 호출(N회 네트워크 왕복)하지 말고, **전용 일괄 엔드포인트(1회 요청)**를 사용합니다.

```typescript
// ❌ 행마다 개별 호출 — N번의 네트워크 왕복
for (const row of rows) {
  await createPerformanceRecord(row);
}

// ✅ 한 번의 요청으로 서버가 일괄 처리
await createBulkAggregate(rows);
// 유형별로 createBulkIndividual · createBulkPartner · createBulkRecords(출석부) · bulkCreateClients(이용자) 동일 패턴
```

> 레거시 Firestore에서 다건 수정·삭제는 개별 호출 대신 `writeBatch`로 묶어 1회 커밋한다.
> (예로 들던 `src/lib/firestore/organizations.ts`는 기관 도메인이 `/api/organizations`로 이관되며 삭제됐다.
>  현재 `src/lib/firestore/`에 `writeBatch` 사용처는 없다 — 남은 레거시 모듈은 공휴일·알림·급식 운영일지·사전 등록 넷뿐이고 전부 단건 쓰기다.)

### 4. 집계는 서버에서 계산 (통계/대시보드)

조회수·합계 등 집계 데이터는 원본 실적을 클라이언트로 전부 내려받아 계산하지 않습니다. **서버에서 집계하는 통계 엔드포인트**(`getCategoryStats`, `getPerformanceOverview`, `getMemberStats`)를 호출해 결과 행만 받습니다.
슈퍼관리자 대시보드처럼 무거운 전사 집계는 배치(`dailyNightlyBatch`)가 Firestore 캐시 문서에 미리 계산해 두고, 클라이언트는 캐시 1회 Read만 합니다.
