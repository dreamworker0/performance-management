---
name: add-hook
description: 프로젝트 컨벤션에 맞게 새 커스텀 훅을 추가하는 가이드. 기존 훅 인벤토리, 신규 도메인(Cloud Run API) vs 레거시(Firestore) 데이터 출처 구분, 파일 템플릿, organizationId 격리, 검증까지.
---

# 커스텀 훅 추가 스킬

`src/hooks/`에 새 훅을 추가하는 절차와 컨벤션. 데이터 출처(신규 도메인 API vs 레거시 Firestore) 구분이 핵심 → [CLAUDE.md "절대 규칙" 6·7번](../../../CLAUDE.md), [FIRESTORE_BOUNDARY](../../../docs/FIRESTORE_BOUNDARY.md).

## 기존 훅 현황

새 훅을 만들기 전에 **기존 훅과 역할이 겹치지 않는지** 반드시 확인한다.

| 훅 | 역할 | 위치 |
|---|---|---|
| `useAuth` | 인증 상태 + 사용자 정보(`userData.organizationId`, `role`) 제공 (전역 Context) | `hooks/useAuth.tsx` |
| `useToast` | 액션형 토스트 알림 (Zustand store 래퍼) | `hooks/useToast.ts` |
| `useConfirm` | 확인 모달 호출 (Zustand store 래퍼, `window.confirm` 대체) | `hooks/useConfirm.ts` |
| `useTheme` | 라이트/다크 테마 상태·토글 (Zustand store 래퍼) | `hooks/useTheme.ts` |
| `useFontSize` | 글자 크기 설정 (Zustand store 래퍼) | `hooks/useFontSize.ts` |
| `useCategoryTree` | 사업(관항목) 트리 조회·CRUD·엑셀 (API: `categories`) | `hooks/useCategoryTree.ts` |
| `usePartnerManager` | 단체(Partner) 목록 + CRUD 핸들러 (API: `partners`) | `hooks/usePartnerManager.ts` |
| `useEmployeeManager` | 직원 관리 상태 + CRUD (API: `users`·`master` / 레거시: 사전등록·초대코드) | `hooks/useEmployeeManager.ts` |
| `useClientBulkUpload` | 이용자 엑셀 일괄 업로드 상태머신 (API: `clients`) | `hooks/useClientBulkUpload.ts` |
| `useCategoryBulkUpload` | 사업 트리 엑셀 일괄 업로드 (API: `categories`) | `hooks/useCategoryBulkUpload.ts` |
| `useFeedbackManagement` | 사용자 피드백 목록·답변·초안 재생성 (API: `feedback`) | `hooks/useFeedbackManagement.ts` |
| `useMyOrganization` | 내 기관 정보 조회 (API: `organizations`) | `hooks/useMyOrganization.ts` |
| `useFiscalYear` | 회계연도 선택 + 데이터 보유 연도 목록 (API: `categories`) | `hooks/useFiscalYear.ts` |
| `useOfflineQueue` | 오프라인 실적 임시 큐 + 온라인 복귀 시 동기화 (API: `performance`) | `hooks/useOfflineQueue.ts` |
| `useSettings` | 기관 설정·맞춤 공휴일 관리 (레거시 Firestore) | `hooks/useSettings.ts` |
| `useOrgApplication` | 기관 사용 신청 폼 로직 (Cloud Functions `httpsCallable`) | `hooks/useOrgApplication.ts` |
| `useNotification` | FCM 푸시 알림 권한·토큰 관리 (토큰은 레거시 Firestore 저장) | `hooks/useNotification.ts` |
| `useAdminBadges` | 관리자 사이드바 배지 카운트 (현재 stub — API 기반 구현 예정) | `hooks/useAdminBadges.ts` |
| `useRetry` | 네트워크 에러 감지 + 자동 재시도 유틸리티 | `hooks/useRetry.ts` |
| `useBackButton` | 안드로이드 뒤로가기 처리 (루트 경로에서 종료 확인) | `hooks/useBackButton.ts` |
| `useForceLightMode` | 공개 페이지(랜딩·인증) 강제 라이트 모드 | `hooks/useForceLightMode.ts` |
| `useOrientationLock` | PWA 세로모드(portrait) 잠금 | `hooks/useOrientationLock.ts` |

### 훅 유틸리티 (`hooks/utils/`)

순수 함수는 훅이 아닌 `hooks/utils/`에 배치한다 (단위 테스트·재사용 용이):

| 파일 | 역할 |
|------|------|
| `aggregationUtils.ts` | 통계·분석 공통 집계/날짜 추출 유틸 |
| `clientBulkParse.ts` | 이용자 일괄 업로드 엑셀 셀 파싱·그룹 병합 유틸 |

## 훅 생성 규칙

### 네이밍

- 파일명: `use` + PascalCase + `.ts` (예: `useNewFeature.ts`)
- Context 기반 훅만 `.tsx` (JSX 문법이 필요한 경우 — 예: `useAuth.tsx`)
- 함수명: `use` + PascalCase. 프로젝트는 named export(`export function useX`)와 default export가 혼재하니 같은 폴더의 인접 훅을 따른다.

### 파일 구조 템플릿 — 신규 도메인 데이터 훅 (기본)

> 신규 도메인(실적·이용자·사업·단체·출석부·상담)은 **반드시 `src/lib/api/{domain}.ts`(Cloud Run API)** 경유. `organizationId` 격리는 서버가 Auth 토큰에서 자동 주입하므로 **클라이언트에서 넘기지 않는다.** 역할별 파생 로직이 필요하면 `useAuth`의 `userData.role`을 참고.

```ts
import { useState, useEffect, useMemo, useCallback } from 'react';
import toast from 'react-hot-toast';
// 신규 도메인 데이터는 반드시 Cloud Run API 클라이언트 경유 (예: src/lib/api/clients.ts)
import { getItems, createItem, type Item, type CreateItemInput } from '../lib/api/myDomain';
import { useConfirm } from './useConfirm';

/**
 * useMyDomain — 기능 설명 (한국어)
 * 사용 컴포넌트: ComponentName
 * 데이터 출처: Cloud Run API(src/lib/api/myDomain.ts). organizationId는 서버가 토큰으로 격리.
 */
export function useMyDomain() {
    const { confirm } = useConfirm();

    // 1. 상태 선언
    const [items, setItems] = useState<Item[]>([]);
    const [loading, setLoading] = useState(true);

    // 2. 데이터 로드 (organizationId를 클라이언트에서 넘기지 않는다)
    const load = useCallback(async () => {
        setLoading(true);
        try {
            const data = await getItems();
            setItems(data);
        } catch (err) {
            console.error('목록 로드 실패:', err);
            toast.error(err instanceof Error ? err.message : '목록을 불러오지 못했습니다.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void load(); }, [load]);

    // 3. 파생 상태 (useMemo)
    const activeCount = useMemo(() => items.filter(i => i.isActive).length, [items]);

    // 4. 이벤트 핸들러
    const handleCreate = async (input: CreateItemInput) => {
        await createItem(input);
        await load();
    };

    // 5. 리턴 (컴포넌트에서 사용할 값들)
    return { items, loading, activeCount, handleCreate };
}
```

> 사용할 API 클라이언트 함수가 아직 없다면 먼저 만든다 → [add-api-route 스킬 §7](../add-api-route/SKILL.md).

### 레거시 도메인 훅 (Firestore)

기관 신청·승인, 피드백, 공휴일 캐시, 알림 토큰, 슈퍼관리자 대시보드 같은 **레거시 도메인만** `src/lib/firestore/{domain}.ts` 모듈을 경유한다. 이 경우 `useAuth`에서 `organizationId`를 꺼내 격리 조건으로 넘긴다.

```ts
import { useAuth } from './useAuth';
import { getCustomHolidays } from '../lib/firestore'; // 레거시 전용

const { userData } = useAuth();
const orgId = userData?.organizationId;
// ...
if (!orgId) return;
const holidays = await getCustomHolidays(orgId);
```

### 구조 패턴 분류

| 패턴 | 설명 | 예시 |
|------|------|------|
| **데이터 훅** | 신규 도메인 API 조회·가공 | `useCategoryTree`, `useMyOrganization`, `useFiscalYear` |
| **폼 훅** | 폼 상태·유효성검사·제출 로직 | `useOrgApplication`, `useClientBulkUpload` |
| **CRUD 훅** | 목록 조회 + 생성·수정·삭제 핸들러 | `usePartnerManager`, `useEmployeeManager` |
| **Context/Store 훅** | 전역 상태 제공 (Provider·Zustand store 래퍼) | `useAuth`, `useToast`, `useConfirm`, `useTheme` |
| **유틸 훅** | 브라우저/UI 관련 기능 | `useBackButton`, `useForceLightMode`, `useOrientationLock` |

## 컴포넌트에서 사용

```tsx
import { useMyDomain } from '../../hooks/useMyDomain';

export default function NewComponent() {
    const { items, loading, handleCreate } = useMyDomain();

    if (loading) {
        return (
            <div className="flex items-center justify-center py-20">
                <div className="w-8 h-8 spinner" />
            </div>
        );
    }

    return (
        <div className="space-y-4">
            {/* items 렌더링 */}
        </div>
    );
}
```

## 주의사항

1. **데이터 출처 구분이 최우선** — 신규 도메인 데이터는 `src/lib/api/{domain}.ts`(`apiFetch` 래퍼) 경유. 훅에서 `fetch`·Firestore(`getDocs`/`onSnapshot`) 직접 호출 금지. 레거시 도메인만 `src/lib/firestore/{domain}.ts` 경유. 종착지 판단은 [FIRESTORE_BOUNDARY](../../../docs/FIRESTORE_BOUNDARY.md), 규칙은 [agents.md D9](../../agents.md).
2. **organizationId 격리** — 신규 도메인 API는 서버가 Auth 토큰으로 자동 격리(클라이언트에서 넘기지 않음). 레거시 Firestore 훅은 `useAuth`의 `organizationId`로 `where('organizationId', '==', orgId)`.
3. **cleanup 필수** — `onSnapshot`·이벤트 리스너·`setInterval` 사용 시 `useEffect` return에서 해제.
4. **loading 상태 필수** — 비동기 데이터는 반드시 `loading` 상태를 반환한다.
5. **에러 처리** — `console.error('한글 설명:', err)` + 사용자 알림은 `toast`/`useToast`. `catch (err)`로 받고 `err instanceof Error`로 narrow(`any` 금지, [agents.md D2](../../agents.md)). `alert()` 금지.

## 검증

```bash
npm run type-check  # 타입 에러 없는지 확인
npm run lint        # ESLint 통과 확인
npm test            # 관련 단위 테스트 (테스트 작성은 write-test 스킬 참조)
```

훅에 순수 로직이 있으면 단위 테스트를 함께 작성한다 → [write-test 스킬](../write-test/SKILL.md).
