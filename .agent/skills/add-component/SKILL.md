---
name: add-component
description: 프로젝트 구조와 네이밍 컨벤션에 맞게 새 React 컴포넌트를 추가하는 가이드. 위치 결정, 공통 컴포넌트 재사용, 신규 도메인 API vs 레거시 Firestore 데이터 연동, 라우트 등록까지.
---

# 새 컴포넌트 추가 스킬

## 추가 절차

### 1. 위치 결정

```
src/components/
├── admin/       ← 기관관리자 전용 (AdminLayout 하위 라우트)
├── employee/    ← 기관직원 전용 (EmployeeLayout 하위 라우트)
├── auth/        ← 인증/온보딩 (로그인, 초대코드, 기관신청)
├── common/      ← 공통 UI 컴포넌트 (2개 이상 역할에서 사용)
├── superAdmin/  ← 슈퍼관리자 전용 (SuperAdminLayout 하위 라우트)
```

> 상세 위치 결정 기준: [agents.md §5.2](../../agents.md)

### 2. 기존 공통 컴포넌트 재사용 확인

새 컴포넌트를 만들기 전에 `common/`에 이미 있는지 확인:

| 컴포넌트 | 역할 |
|---------|------|
| `ConfirmModal` | 확인/취소·텍스트 입력 모달 (`useConfirm`으로 호출) |
| `EmptyDetailPanel` | 목록 미선택 시 우측 상세 영역 빈 상태 (client/employee/partner/category 타입별 아이콘) |
| `NotificationBell` | 알림 벨 아이콘 + 드롭다운 |
| `ErrorBoundary` | React 에러 경계 |
| `OfflineBanner` | 오프라인 상태 안내 배너 |
| `Skeleton` | 로딩 스켈레톤 (`SkeletonBox` 등) |
| `DocumentViewer` | 증빙서류(이미지/PDF) 뷰어 |
| `FeedbackForm` | 로그인 사용자 피드백 폼 |
| `PublicFeedbackModal` | 공개(비로그인) 피드백 모달 |
| `AskAIModal` | AI 질의응답 모달 (FAQ·사용 설명서 기반) |
| `UserManual` | 사용 설명서 모달 |
| `SEOHead` | SEO 메타 태그 |
| `PublicNav` | 공개 페이지 네비게이션 |
| `InstallPrompt` / `IOSInstallPrompt` | PWA 설치 유도 배너 (안드로이드 Chrome / iOS Safari) |
| `UpdatePrompt` | 서비스 워커 업데이트 알림 |
| `InAppBrowserWarning` | 인앱 브라우저에서 외부 브라우저로 열기 안내 |

> 좌측 목록 + 우측 상세 패널 화면이면 [detail-panel-pattern 스킬](../detail-panel-pattern/SKILL.md)과 `EmptyDetailPanel`을 먼저 참고한다.

### 3. 파일 생성

`PascalCase.tsx` 파일을 생성한다:

```tsx
import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth'; // named export (useAuth.tsx)

export default function NewComponent() {
    const { userData } = useAuth();
    const orgId = userData?.organizationId;

    return (
        <div className="space-y-6">
            <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100">제목</h2>
            {/* 내용 */}
        </div>
    );
}
```

> 스타일링 상세 규칙: [design-system.md](../../rules/design-system.md)
> 다크 모드 색상 페어링 표: [design-system.md §1](../../rules/design-system.md)
> 브라우저 팝업 금지 / useConfirm 사용: [agents.md §1 D1~D3](../../agents.md)

### 4. 탭 UI 패턴 (2개 이상 탭 전환 시)

```tsx
{/* 탭 컨테이너 */}
<div className="flex gap-1 mb-4 bg-surface-100 dark:bg-surface-800 rounded-xl p-1">
    <button
        onClick={() => setTab('first')}
        className={`flex-1 py-2 px-4 rounded-lg text-sm font-medium transition-all
            ${tab === 'first'
                ? 'bg-white dark:bg-surface-700 text-surface-900 dark:text-surface-100 shadow-sm'
                : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:text-surface-300'}`}
    >
        첫 번째 탭
    </button>
</div>
```

### 5. 데이터 연동 (신규 도메인 = API, 레거시 = Firestore)

컴포넌트에서 `fetch`·`getDocs`/`onSnapshot`을 직접 호출하지 않는다 → [agents.md D9](../../agents.md). 도메인에 따라 import 경로가 갈린다:

```tsx
// ✅ 신규 도메인(실적·이용자·사업·단체·상담·출석부)은 Cloud Run API 클라이언트 경유
import { getClients, createClient } from '../../lib/api/clients';

// ✅ 레거시 도메인(기관 설정·공휴일·알림 토큰·피드백 등)만 Firestore 모듈 경유
import { getCustomHolidays } from '../../lib/firestore';
```

- 신규 도메인 API는 `organizationId`를 서버가 Auth 토큰으로 격리하므로 클라이언트에서 넘기지 않는다. 레거시 Firestore 함수는 `userData.organizationId`를 인자로 넘긴다.
- 로딩 로직이 조금이라도 복잡하면 컴포넌트가 아니라 커스텀 훅으로 분리한다 → [add-hook 스킬](../add-hook/SKILL.md).
- 신규/레거시 종착지 판단: [FIRESTORE_BOUNDARY](../../../docs/FIRESTORE_BOUNDARY.md).

### 6. 라우트 등록

해당 Layout 파일에서 `lazyWithRetry`로 동적 import:

```tsx
const NewComponent = lazyWithRetry(() => import('./NewComponent'));

// Routes에 추가
<Route path="new-feature" element={<NewComponent />} />
```

사이드바/탭에 네비게이션 링크도 추가한다.

### 7. 검증

자동 교정 루프를 실행한다 → [agents.md §2](../../agents.md) (`npm run type-check` → `npm run lint` → `npm test`).
