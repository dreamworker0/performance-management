---
description: Firebase Auth 토큰 만료 및 갱신, 세션 유지와 관련된 복원력(Resilience) 가이드라인.
---

# 🛡️ 인증 토큰 복원력 규칙 (Token Auth Resilience)

**사회복지관 실적관리(performance-management)** 앱은 모바일 브라우저(iOS Safari, Samsung Internet 등)에서 주로 사용되며, 백그라운드 전환 후 Firebase 인증 토큰이 만료되거나 세션이 유실될 위험이 있다. 이에 대응하기 위해 아래 규칙을 준수한다.

## 1. 인증 토큰 래퍼 — `apiFetch` 사용 의무

이 프로젝트의 모든 Cloud Run API 호출은 **`src/lib/api/client.ts`의 `apiFetch` 래퍼**를 통해야 한다.

```ts
// ✅ 올바른 API 호출
import { apiFetch } from '../lib/api/client';

const result = await apiFetch<ResponseType>('/performance-records', {
  method: 'POST',
  body: JSON.stringify(payload),
});

// ❌ 직접 fetch 호출 금지
const res = await fetch('/api/performance-records', { ... });
```

`apiFetch`가 자동으로 처리하는 것:
- `auth.currentUser.getIdToken()` 으로 현재 토큰 획득 → `Authorization: Bearer {token}` 헤더 주입
- **401 응답 시 자동 토큰 강제 갱신** (`getIdToken(true)`) 후 1회 재시도
- 재시도 후에도 401이면 `auth.signOut()` 호출 + `ApiError(401, ...)` throw

## 2. 세션 유지 (Persistence) 설정

- `src/lib/firebase.ts`에서 Auth 인스턴스 초기화 시 명시적으로 `browserLocalPersistence`를 설정한다.
- iOS Safari ITP(Intelligent Tracking Prevention) 대응: `setPersistence` 완료 후 상태 구독을 시작하도록 설계.

## 3. ApiError 처리 패턴

`apiFetch`는 비정상 응답 시 `ApiError(status, message, body)`를 throw한다. `instanceof`로 좁혀서 분기한다:

```ts
import { apiFetch, ApiError } from '../lib/api/client';
import toast from 'react-hot-toast';
import { captureError } from '../lib/sentry';

try {
  await apiFetch('/some-endpoint', { method: 'POST', body: JSON.stringify(data) });
} catch (err) {
  if (err instanceof ApiError) {
    if (err.status === 409) {
      toast.error('이미 등록된 항목입니다.');
      return;
    }
    if (err.status === 401) {
      // apiFetch가 이미 자동 로그아웃 처리함 — 추가 처리 불필요
      return;
    }
    toast.error(err.message || '요청에 실패했습니다.');
  } else {
    captureError(err, { context: 'handleSave' });
    toast.error('저장 중 오류가 발생했습니다.');
  }
}
```

## 4. 오프라인 상태에서의 토큰 처리

- 오프라인 상태(`isOnline === false`)에서는 API를 호출하지 않고 `useOfflineQueue.addToQueue()`로 임시 보관한다.
- 재연결 후 `syncAll()` 호출 시 토큰은 `apiFetch` 내부에서 자동 갱신되므로 별도 처리 불필요.
- 장시간 오프라인 후 동기화 시 토큰이 만료되어 있어도 `apiFetch`의 재시도 로직이 자동 처리.

## 5. 백엔드(Cloud Run) 타임아웃 방어

모바일 네트워크 지연으로 API 응답이 늦어질 수 있다:
- 중요 트랜잭션(실적 일괄 동기화 등)은 UI에서 `syncing` 상태를 표시하고 중복 요청을 차단한다.
- API 응답 지연이 심각한 경우 `useRetry` 훅으로 재시도 로직을 보강한다.

## 6. UI/UX 피드백

- `ApiError(401)` → `apiFetch`가 자동으로 `signOut()` 처리. 단, 사용자에게 "세션이 만료되었습니다. 다시 로그인해주세요" 토스트를 표시하고 로그인 화면으로 유도해야 한다.
- 단순히 "에러 발생" 토스트만 띄운 채 무한 루프에 빠지게 두어서는 안 된다.
- 네트워크 오류(`TypeError: Failed to fetch`)는 오프라인 큐 안내 메시지로 처리한다.
