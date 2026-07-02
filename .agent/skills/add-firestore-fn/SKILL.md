---
name: add-firestore-fn
description: src/lib/firestore/ 디렉터리에 레거시 도메인용 Firestore 함수를 추가하거나 기존 컬렉션 문서에 필드를 더하고 컴포넌트에서 사용하는 패턴 가이드. 기관·사용자·공휴일·알림·급식(레거시) 등 Firestore 전용 도메인에만 적용.
---

# Firestore 함수 추가 스킬 (레거시 도메인 전용)

> ⚠️ **먼저 도메인을 확인하라.** 신규 도메인(실적·이용자·사업·단체·출석부·상담)은 Firestore가 아니라 **PostgreSQL + Cloud Run API**에 산다. 이 도메인은 절대 Firestore로 라우팅하지 말고 [add-api-route 스킬](../add-api-route/SKILL.md)을 써라.
>
> **이 스킬은 레거시 Firestore 도메인 전용**이다 — 기관 신청·승인 워크플로, 사용자/역할, 슈퍼관리자, 공휴일 캐시, 알림 토큰, 사전등록 직원, 급식 기록(레거시). 종착지 결정 기준은 [docs/FIRESTORE_BOUNDARY.md](../../../docs/FIRESTORE_BOUNDARY.md), 아키텍처 절대 규칙은 [CLAUDE.md](../../../CLAUDE.md) 참고.

## firestore/ 디렉터리 구조

`src/lib/firestore/`는 **레거시 도메인별로 분리**된 TypeScript 모듈 구조입니다:

```
src/lib/firestore/
├── index.ts              ← 모듈 re-export 진입점
├── organizations.ts      ← 기관 신청·승인·초대코드 CRUD
├── users.ts              ← 사용자/멤버 CRUD, 역할 조회
├── superAdmin.ts         ← 슈퍼관리자 지정/해제
├── preRegistered.ts      ← 사전등록 직원 명단 (기관 하위)
├── holidays.ts           ← 기관별 커스텀 공휴일 (기관 하위)
├── notifications.ts      ← 인앱 알림 CRUD·실시간 구독
├── mealServiceLogs.ts    ← 급식 실적 기록 (레거시)
└── cache.ts              ← 읽기 캐시 유틸 (cachedQuery / invalidateCache)
```

대부분 `index.ts`를 통해 import합니다:

```ts
import { getNotifications, createNotification } from '../../lib/firestore';
```

> `index.ts`에 re-export된 모듈: `users`, `organizations`, `notifications`, `holidays`, `superAdmin`, `preRegistered`. `mealServiceLogs`·`cache`는 아직 진입점에 노출되지 않아 **해당 파일에서 직접 import**한다 (예: `import { getMealServiceLogs } from '../../lib/firestore/mealServiceLogs'`). 새 함수를 진입점에 노출하려면 아래 "index.ts에 등록" 절차를 따른다.

## 함수 추가 패턴

### 새 함수를 추가할 도메인 파일 선택

| 도메인 | 파일 | 주요 함수 |
|--------|------|-----------|
| 기관 | `organizations.ts` | `createOrganization`, `getOrganization`, `updateOrganization`, `approveOrganization`, `rejectOrganization`, `findOrganizationByInviteCode`, `regenerateInviteCode` |
| 사용자/멤버 | `users.ts` | `getUser`, `createUser`, `updateUser`, `leaveOrganization`, `getOrganizationMembers`, `getOrgAdminUserIds`, `getOrgMemberCounts` |
| 슈퍼관리자 | `superAdmin.ts` | `getSuperAdmins`, `getUserByEmail`, `addSuperAdmin`, `removeSuperAdmin` |
| 사전등록 직원 | `preRegistered.ts` | `getPreRegisteredEmployees`, `addPreRegisteredEmployee`, `deletePreRegisteredEmployee` |
| 커스텀 공휴일 | `holidays.ts` | `getCustomHolidays`, `addCustomHoliday`, `deleteCustomHoliday` |
| 알림 | `notifications.ts` | `createNotification`, `getNotifications`, `markNotificationRead`, `subscribeNotifications`, `deleteNotification` |
| 급식(레거시) | `mealServiceLogs.ts` | `createMealServiceLog`, `updateMealServiceLog`, `deleteMealServiceLog`, `getMealServiceLogs`, `findExistingLog` |
| 읽기 캐시 | `cache.ts` | `cachedQuery`, `invalidateCache` |

> 여기에 없는 도메인(실적·이용자·사업 등)이면 애초에 이 디렉터리 대상이 아니다 → [add-api-route 스킬](../add-api-route/SKILL.md)로 이동.

### 단순 CRUD 함수

```ts
// 데이터 조회 (단건)
export const getItem = async (itemId: string) => {
    const snap = await getDoc(doc(db, 'notifications', itemId));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};

// 데이터 조회 (목록, 조직 격리 필터 포함)
export const getItems = async (orgId: string) => {
    const q = query(
        collection(db, 'notifications'),
        where('organizationId', '==', orgId),
        orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
};

// 데이터 생성
export const createItem = async (data: Record<string, unknown>) => {
    const docRef = await addDoc(collection(db, 'notifications'), {
        ...data,
        createdAt: serverTimestamp(),
    });
    return docRef.id;
};

// 데이터 수정
export const updateItem = async (itemId: string, data: Record<string, unknown>) => {
    await updateDoc(doc(db, 'notifications', itemId), data);
};

// 데이터 삭제
export const deleteItem = async (itemId: string) => {
    await deleteDoc(doc(db, 'notifications', itemId));
};
```

> 기관 하위 서브컬렉션(예: 커스텀 공휴일·사전등록 직원)은 `collection(db, 'organizations', orgId, 'customHolidays')`처럼 상위 문서 경로를 낀다. `holidays.ts`·`preRegistered.ts`의 기존 함수를 참고.

### 실시간 구독 함수

```ts
export const subscribeItems = (orgId: string, callback: (items: Record<string, unknown>[]) => void) => {
    const q = query(
        collection(db, 'notifications'),
        where('organizationId', '==', orgId),
        orderBy('createdAt', 'desc')
    );
    return onSnapshot(q, (snapshot) => {
        const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        callback(items);
    });
};
```

### Cloud Function onCall 호출 함수

레거시 사이드이펙트 함수(가입·승인·알림 등)는 Cloud Functions에 있고, 클라이언트에서 `httpsCallable`로 부른다:

```ts
export const callJoinOrganization = async (data: Record<string, unknown>) => {
    const fn = httpsCallable(functions, 'joinOrganization');
    const result = await fn(data);
    return result.data;
};
```

> 호출 대상 함수를 새로 만들어야 한다면 [add-cloud-function 스킬](../add-cloud-function/SKILL.md) 참고.

## index.ts에 등록

새 함수를 도메인 파일에 추가한 후, `index.ts`에서 re-export합니다:

```ts
// index.ts — 해당 도메인 섹션의 export 목록에 새 함수 추가
export {
    createNotification,
    getNotifications,
    /* ... 기존 함수 ... */
    myNewNotificationFn,   // ← 추가
} from './notifications';
```

> `index.ts`에서 re-export하지 않으면 진입점 경유로 import할 수 없다.

### 완전히 새로운 레거시 도메인이라면

먼저 그 도메인이 정말 Firestore 대상인지 [docs/FIRESTORE_BOUNDARY.md](../../../docs/FIRESTORE_BOUNDARY.md)로 확인한 뒤:

1. `src/lib/firestore/newDomain.ts` 파일 생성
2. `index.ts`에 새 파일의 export 추가

## 기존 문서에 필드 추가

기존 Firestore 컬렉션 문서에 새 필드를 더할 때의 체크리스트 (신규 CRUD 함수를 만들 필요 없이 필드만 추가하는 경우).

### 1. 타입 정의 수정

`src/types/`에서 해당 도메인의 인터페이스를 찾아 필드를 추가한다. **기존 문서에는 이 필드가 없으므로 반드시 optional(`?`)** 로 선언한다.

```ts
// src/types/organization.ts 예시
export interface Organization extends FirestoreDoc {
    name: string;
    message?: string;  // ← 새 필드 (optional)
}
```

### 2. 저장 로직 확인

`src/lib/firestore/` 또는 `src/hooks/`에서 이 필드를 Firestore에 저장하는 코드가 있는지 확인한다.
- 이미 저장 중이면 → 타입만 추가하면 됨
- 아직 저장하지 않으면 → 위 "함수 추가 패턴"으로 저장 로직 보강

### 3. UI에 조건부 렌더링

```tsx
{/* 필드가 있을 때만 표시 */}
{item.newField && (
    <div className="mt-2 px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-100 dark:border-primary-800 text-sm">
        <span className="text-xs font-medium text-primary-500 dark:text-primary-400">📝 라벨</span>
        <p className="text-surface-700 dark:text-surface-300 mt-0.5 whitespace-pre-wrap">{item.newField}</p>
    </div>
)}
```

### 4. 검증

```bash
npx tsc --noEmit
```

**필드 추가 체크리스트**
- [ ] `src/types/` 인터페이스에 optional 필드 추가
- [ ] `src/lib/firestore/`에서 저장 로직 확인/추가
- [ ] 표시 컴포넌트에서 조건부 렌더링 + 다크 모드 스타일(`dark:`)
- [ ] 새 필드로 쿼리/정렬하면 `firestore.indexes.json`에 인덱스 추가
- [ ] Security Rules로 읽기/쓰기 권한이 충분한지 확인
- [ ] `tsc --noEmit` 통과

## 컴포넌트에서 사용

```tsx
import { getNotifications, createNotification } from '../../lib/firestore';

// useEffect에서 조회
useEffect(() => {
    const load = async () => {
        const items = await getNotifications(userData.organizationId);
        setItems(items);
    };
    load();
}, [userData]);

// 이벤트 핸들러에서 생성
const handleCreate = async () => {
    await createNotification({ ...formData, organizationId: userData.organizationId });
};
```

> 컴포넌트에서 `getDocs`/`onSnapshot`을 직접 호출하지 말고 반드시 이 모듈 함수를 경유한다 (CLAUDE.md 절대 규칙 7번).

## 주의사항

1. **도메인 경계 먼저**: 신규 도메인이면 Firestore가 아니라 Cloud Run API다. 헷갈리면 [docs/FIRESTORE_BOUNDARY.md](../../../docs/FIRESTORE_BOUNDARY.md).
2. **도메인별 파일 분리**: 관련 없는 도메인 파일에 함수를 넣지 않는다.
3. **import 확인**: 도메인 파일 상단에서 필요한 Firestore SDK 함수가 이미 import되어 있는지 확인.
4. **organizationId 필수**: 대부분의 쿼리에 `organizationId` 필터를 포함 (멀티테넌트 격리, CLAUDE.md 절대 규칙 1번).
5. **Firestore 인덱스**: 복합 쿼리 사용 시 `firestore.indexes.json`에 인덱스 추가.
6. **하위 호환성**: 기존 문서에 없는 새 필드는 항상 `?.` 또는 `&&`로 방어.
7. **TypeScript 타입**: 매개변수와 반환값에 적절한 타입 지정.
