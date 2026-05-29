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

---

## 🛢️ Firestore 쿼리 성능 최적화 패턴

### 1. 서버사이드 데이터 필터링 (가장 중요)

클라이언트에서 전체 데이터를 가져온 뒤 JavaScript `filter()`를 사용하는 것은 **절대 금지**입니다. Firebase Read 비용 폭증의 주요 원인입니다.

**❌ Bad**
```typescript
// 전체 데이터를 다 가져온 후 최근 1주일 데이터만 필터링 → 모든 문서 읽음
const snap = await getDocs(collection(db, 'reservations'));
const active = snap.docs.filter(doc => doc.data().date >= oneWeekAgo);
```

**✅ Good**
```typescript
// 서버 측에서 1주일치만 질의
const q = query(
  collection(db, 'reservations'),
  where('date', '>=', oneWeekAgoStr),
  where('date', '<=', todayStr)
);
const snap = await getDocs(q);
```

### 2. 필수 기간 제한 강제화

관리자 대시보드라도 **최대 조회 기간(예: 최근 6개월)을 강제**해야 합니다. 무한정 커버리지 쿼리는 작성하지 않습니다.

### 3. 일괄 작업 시 `writeBatch` 활용

여러 문서를 동시에 수정/삭제할 때 `Promise.all` + 개별 다수 호출 대신 `writeBatch`를 사용합니다.

```typescript
import { writeBatch, doc } from 'firebase/firestore';
import { db } from '../firebase';

export async function deleteReservations(ids: string[]) {
  const batch = writeBatch(db);
  ids.forEach(id => batch.delete(doc(db, 'reservations', id)));
  await batch.commit(); // 한 번의 네트워크 요청으로 처리
}
```

### 4. 집계 데이터 캐싱 (통계/대시보드)

조회수·합계 등 집계 목적 데이터는 원본 문서를 전부 읽히지 않습니다.
Cloud Function/배치에서 주기적으로 계산 후 단일 문서(`stats/{orgId}`)에 캐싱하고, 클라이언트는 통계 문서 1회 Read만 합니다.
