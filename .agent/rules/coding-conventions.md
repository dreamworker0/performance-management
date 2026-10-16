---
description: 사회복지관 실적관리(performance-management) 앱 코딩 컨벤션 및 에이전트 행동 규칙. 코드를 작성하거나 수정할 때 반드시 따른다.
---

# 🤖 코딩 컨벤션 & 에이전트 규칙

이 문서는 에이전트가 **사회복지관 실적관리 PWA**의 코드를 작성할 때 따라야 할 규칙이다.

---

## 1. 프로젝트 구조

```
src/
├── components/
│   ├── auth/           ← 인증 관련 (LoginPage, InviteCodePage 등)
│   ├── superAdmin/     ← 슈퍼관리자 전용 화면
│   ├── admin/          ← 기관관리자 전용 화면
│   ├── employee/       ← 직원 전용 화면
│   └── common/         ← 역할 공용 컴포넌트
├── hooks/              ← React 커스텀 훅 (아래 주요 훅 목록 참고)
├── store/              ← Zustand 글로벌 UI 상태 전용
│   ├── useOfflineQueueStore.ts  ← 오프라인 임시 보관 큐 (IndexedDB 기반)
│   ├── useToastStore.ts
│   ├── useThemeStore.ts
│   ├── useConfirmStore.ts
│   └── useFontSizeStore.ts
├── lib/
│   ├── firebase.ts     ← Firebase 초기화 (app, auth, db, storage)
│   ├── api/            ← Cloud Run API 클라이언트 (신규 도메인 전용)
│   │   ├── client.ts   ← apiFetch 래퍼 + ApiError 클래스 (인증 토큰 자동 주입)
│   │   ├── index.ts    ← 모든 API 함수 re-export 진입점
│   │   ├── performance.ts   ← 실적 5유형 API
│   │   ├── categories.ts    ← 사업(관항목) 트리 API
│   │   ├── clients.ts       ← 이용자 API
│   │   ├── partners.ts      ← 단체 API
│   │   ├── counseling.ts    ← 상담 API
│   │   ├── organizations.ts ← 기관 API
│   │   └── ...
│   ├── firestore/      ← Firestore 직접 접근 (레거시 도메인 전용)
│   ├── sentry.ts       ← Sentry 초기화 + captureError 헬퍼
│   ├── faqData.ts      ← FAQ 데이터
│   └── releaseNotes.ts ← 릴리스 노트 데이터
├── types/              ← 도메인별 타입 정의
│   ├── performance.ts  ← 신규 5유형 실적 타입
│   └── records.ts      ← 레거시 타입 (deprecated, counseling만 살아있음)
├── contexts/           ← React Context (ConfirmContext, ThemeContext, FontSizeContext)
├── index.css           ← TailwindCSS + 커스텀 스타일
├── App.tsx             ← 역할별 라우팅
└── main.tsx            ← React 엔트리
```

### 파일 위치 결정 기준
- **역할 전용 화면** → `components/{role}/`에 생성
- **2개 이상 역할에서 사용** → `components/common/`
- **데이터 접근** → `lib/api/{domain}.ts`에 추가 후 `lib/api/index.ts`에서 re-export (프론트는 Firestore를 쓰지 않는다 — 2026-10-16 A5)
- **새 커스텀 훅** → `hooks/`에 생성
- **전역 UI 상태(비도메인)** → `store/`에 Zustand 스토어 추가
- **외부 API 연동** → `lib/`에 별도 파일

---

## 2. 주요 커스텀 훅 목록

에이전트는 새 훅 추가 전 아래 목록과 역할이 겹치지 않는지 먼저 확인한다.

| 훅 | 역할 |
|---|---|
| `useAuth` | 인증 상태 + 사용자 정보 (전역 Context) |
| `useToast` | 토스트 알림 표시 (전역 Context) |
| `useConfirm` | 확인/취소 다이얼로그 (전역 Context) |
| `useTheme` | 다크/라이트 테마 전환 |
| `useFontSize` | 글꼴 크기 설정 |
| `useAdminBadges` | 관리자 사이드바 배지 실시간 구독 |
| `useMyOrganization` | 현재 로그인 기관 정보 조회 |
| `useCategoryTree` | 사업(관항목) 트리 로드 및 상태 관리 |
| `useCategoryBulkUpload` | 사업 일괄 업로드 로직 |
| `useClientBulkUpload` | 이용자 일괄 업로드 로직 |
| `useEmployeeManager` | 직원 관리 CRUD |
| `useFeedbackManagement` | 피드백 관리 |
| `useFiscalYear` | 회계연도 계산 |
| `useNotification` | FCM 푸시 알림 토큰 관리 |
| `useOfflineQueue` | 오프라인 큐 동기화 (IndexedDB ↔ Cloud Run API) |
| `useOrgApplication` | 기관 신청 폼 로직 |
| `useRetry` | 재시도 로직 (에러 시 자동 재시도) |
| `useServiceDashboard` | 서비스 대시보드 데이터 |
| `useSettings` | 기관 설정 관리 |
| `useBackButton` | 모바일 뒤로가기 처리 |
| `useForceLightMode` | 랜딩/인증 페이지 강제 라이트 모드 |
| `useOrientationLock` | 화면 회전 잠금 (PDF 출력 시 가로 모드) |

> ✅ 새 기능 추가 시 **기존 훅과 역할이 겹치지 않는지** 먼저 확인한다.

---

## 3. API 호출 패턴

### 3.1 신규 도메인 — `lib/api/` 경유 필수

```ts
// ✅ 신규 도메인 (실적·이용자·사업·단체·상담)
import { createPerformanceRecord } from '../../lib/api/performance';
import { getClients } from '../../lib/api/clients';

// ❌ 컴포넌트에서 fetch 직접 호출 금지
// ❌ 신규 도메인에서 Firestore 직접 호출 금지
```

`apiFetch` 래퍼(`lib/api/client.ts`)가 자동으로 처리하는 것:
- Firebase Auth 토큰 헤더 주입 (`Bearer {token}`)
- 401 응답 시 토큰 강제 갱신 후 1회 재시도
- 재시도 후에도 401이면 자동 로그아웃
- 비정상 응답 → `ApiError(status, message)` throw

### 3.2 Firestore — 프론트에서 쓰지 않는다

2026-10-16 Firestore 종결 A5로 `firebase/firestore`·`src/lib/firestore/`를 걷어냈다. 레거시 도메인(기관 신청·피드백·공휴일·알림·급식 운영일지·사전 등록)도 전부 PG로 옮겨 `lib/api/`를 거친다. ESLint GUARD-4가 `src/` 전체에서 `firebase/firestore` import를 막는다.

### 3.3 조직 격리

- **모든 API 쿼리**에 `organizationId` 조건 포함
- Cloud Run API: `req.organizationId`로 미들웨어가 자동 주입
- Firestore(서버 미러, API·Functions 전용): `where('organizationId', '==', orgId)` 조건 필수

---

## 4. 컴포넌트 작성 규칙

### 4.1 함수 컴포넌트 + named export
```jsx
// ✅ 권장
export default function ComponentName() { ... }

// ❌ 비권장
const ComponentName = () => { ... };
export default ComponentName;
```

### 4.2 파일 내 구조 순서
```jsx
// 1. import
import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { getClients } from '../../lib/api/clients';

// 2. 상수 (파일 최상단, 컴포넌트 밖)
const CONSTANTS = [...];

// 3. 헬퍼 함수 (컴포넌트 밖)
const helperFunction = (param) => { ... };

// 4. 메인 컴포넌트
export default function MainComponent() {
    // 4a. hooks (useAuth, useNavigate, useState, useEffect 순)
    // 4b. 파생 상태 (useMemo, computed values)
    // 4c. 이벤트 핸들러 (handle~, on~)
    // 4d. 로딩 상태 early return
    // 4e. JSX return
}

// 5. 보조 컴포넌트 (같은 파일 내, 단 800줄 초과 시 파일 분리 필수)
function SubComponent({ props }) { ... }
```

### 4.3 상태 관리
- **전역 인증 상태**: `useAuth` 컨텍스트
- **전역 UI 상태** (테마, Toast, 모달): Zustand (`store/`)
- **도메인 데이터**: Zustand에 넣지 않음 — 훅에서 로컬 `useState` + API 호출
- **실시간 구독**: `onSnapshot` 사용 시 반드시 cleanup 반환

---

## 5. 네이밍 컨벤션

| 대상 | 규칙 | 예시 |
|------|------|------|
| 컴포넌트 파일 | PascalCase | `RecordEntryPage.tsx` |
| 유틸 파일 | camelCase | `performance.ts`, `client.ts` |
| 컴포넌트 함수 | PascalCase | `function RecordEntryPage()` |
| 이벤트 핸들러 | `handle` + 동사 | `handleSave`, `handleSubmit` |
| 상태 변수 | camelCase | `loading`, `performanceRecords` |
| 상태 setter | `set` + 변수명 | `setLoading`, `setRecords` |
| 상수 | UPPER_SNAKE_CASE | `RECORD_TYPES`, `SESSION_OPTIONS` |
| API 함수 | 동사 + 명사 | `getClients`, `createPerformanceRecord` |
| CSS 클래스 (커스텀) | kebab-case | `glass-card`, `btn-primary` |
| 한글 주석 | 용도 설명 | `// 오프라인 큐에서 동기화` |

---

## 6. 공통 UI 패턴

### 6.1 페이지 구조
```jsx
return (
    <div className="max-w-4xl mx-auto animate-fade-in">
        <div className="flex items-center justify-between mb-6">
            <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100">페이지 제목</h1>
            <button className="btn-primary btn-sm">액션 버튼</button>
        </div>
        <div className="glass-card p-5">
            ...
        </div>
    </div>
);
```

### 6.2 로딩 상태
```jsx
if (loading) {
    return (
        <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 spinner" />
        </div>
    );
}
```

### 6.3 빈 상태
```jsx
<div className="glass-card p-8 text-center">
    <div className="text-4xl mb-3">📋</div>
    <p className="text-surface-500 dark:text-surface-400 mb-2">데이터가 없습니다</p>
    <button className="btn-sm btn-primary">생성하기</button>
</div>
```

### 6.4 확인 다이얼로그 (useConfirm 훅)
```tsx
import { useConfirm } from '../../contexts/ConfirmContext';

const { confirm } = useConfirm();

const ok = await confirm({
    message: '정말 삭제하시겠습니까?',
    title: '삭제 확인',
    confirmText: '삭제',
    confirmColor: 'danger',  // 'primary' | 'danger' | 'warning'
});
if (!ok) return;
```
> ⛔ **`window.confirm()`, `window.alert()`, `window.prompt()` 절대 사용 금지**
> - 확인/취소 → `useConfirm().confirm()` 훅 사용
> - 알림 → `useToast().showToast()` 또는 `react-hot-toast` 사용

### 6.5 알림/토스트
```ts
import toast from 'react-hot-toast';
// 또는 커스텀 훅
import { useToast } from '../../hooks/useToast';
const { showToast } = useToast();
showToast('저장되었습니다', 'success');
```

---

## 7. 기술 스택 제약사항

- **React 19**: 함수 컴포넌트 + Hooks만 사용 (클래스 컴포넌트 금지)
- **TypeScript**: `any` 타입 사용 엄격히 금지. `unknown` + 타입 가드 사용
- **TailwindCSS v4**: `@theme` 등 v4 문법 사용 권장
- **라우팅**: React Router v7 (`Routes`, `Route`, `NavLink`, `useNavigate`, `useLocation`)
- **Firebase**: v9+ Modular SDK (`import { ... } from 'firebase/auth'` 등 — 프론트는 Auth·Storage·Messaging·Functions·App Check만 쓴다. Firestore는 쓰지 않는다)
- **상태 관리**: Zustand (전역 UI 상태), `useState`/`useEffect` (로컬·서버 데이터)
- **빌드**: Vite 8 (HMR, ESM)
- **Node.js**: v22 LTS 권장 (Functions·Cloud Run 런타임 일치). Node 24도 빌드 가능 — 과거 Rollup 빌드 실패는 Vite 8 전환으로 해소

---

## 8. 코드 품질 규칙

1. **불필요한 의존성 금지**: 이미 사용 중인 라이브러리로 해결 가능하면 새 라이브러리를 추가하지 않는다
2. **한글 커밋 메시지**: Conventional Commits + 한국어 (`feat: 오프라인 큐 동기화 기능 추가`)
3. **console.error**: 에러 로깅 시 한글 설명 포함 (`console.error('실적 저장 실패:', err)`)
4. **JSX 중복 최소화**: 반복되는 UI 패턴은 함수 또는 서브 컴포넌트로 추출
5. **하드코딩 금지**: 역할명(`'admin'`, `'employee'`), 이메일은 상수로 관리
6. **800줄 초과 컴포넌트 금지**: 커스텀 훅 및 서브 컴포넌트로 의무 분할 ([refactoring-guideline](../skills/refactoring-guideline/SKILL.md) 참고)
