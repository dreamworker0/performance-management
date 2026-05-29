# 글로벌 룰: PWA 및 오프라인 우선주의 체크 (Offline-First Validation)

이 규칙은 **사회복지관 실적관리(performance-management)** 프로젝트에서 데이터를 읽거나 쓰는 기능을 추가/수정할 때 **반드시 준수**해야 하는 글로벌 행동 규칙입니다.

## 1. 목적

사회복지관 직원이 현장 방문, 프로그램 진행 중 실적을 입력할 때 네트워크가 불안정할 수 있습니다. 네트워크 오류 상황에서도 데이터 유실 없이 실적을 임시 보관하고, 네트워크 복구 시 자동 동기화할 수 있도록 오프라인 우선 패턴을 적용합니다.

## 2. 현재 구현된 오프라인 큐 아키텍처

### 핵심 파일
- `src/store/useOfflineQueueStore.ts` — Zustand + IndexedDB 기반 임시 보관 스토어
- `src/hooks/useOfflineQueue.ts` — 큐 조작 + 네트워크 감지 + 동기화 로직 훅

### 동작 흐름
```
실적 저장 시도
   │
   ├─ 온라인 + 저장 성공 → 완료
   │
   ├─ 오프라인 감지 → addToQueue() → IndexedDB에 임시 보관 → 사용자에게 토스트 안내
   │
   └─ 네트워크 복구 (online 이벤트) → toast.success 알림
        └─ 사용자가 syncAll() 호출 → 순차 동기화 → 성공 건 removeFromQueue()
             ├─ HTTP 409 중복 → skippedCount++ + 큐에서 제거
             └─ 500/503 일시 오류 → failedCount++ + 큐 보존 + 루프 탈출
```

### 동기화 방식
- **순차 동기화**: 병렬 처리 시 API 503, RDBMS Lock 우려가 있으므로 순차(`for...of`) 방식 사용
- **중복 방지**: HTTP 409 응답은 이미 서버에 있는 데이터로 간주, 자동 건너뜀 처리

## 3. 세부 원칙

- **선행 룰 확인**: 데이터 CUD(생성/수정/삭제) 로직 구현 요청을 받을 시 항상 이 규칙을 염두에 둡니다.
- **오프라인 감지**: `useOfflineQueue` 훅의 `isOnline` 상태를 활용합니다. `navigator.onLine` 직접 사용은 지양.
- **낙관적 업데이트**: 가능한 경우 UI에서 먼저 업데이트된 화면을 표시하여 사용자 경험의 중단을 방지합니다.
- **큐 데이터 구조**: `PerformanceDraft` 타입(`store/useOfflineQueueStore.ts`)을 따릅니다. 임의 확장 시 타입 파일도 함께 수정합니다.
- **중복 호출 금지**: `syncAll()`이 이미 `syncing === true`인 상태에서 중복 호출되지 않도록 UI에서 비활성화 처리합니다.

## 4. 에이전트 체크리스트

에이전트는 사용자가 "저장 기능 만들어줘", "실적 등록 버튼", "API 호출되게 해줘" 등을 요청할 때 다음을 체크해야 합니다:

1. 오프라인 상태에서 이 기능을 사용할 경우 어떻게 UI를 처리할 것인가?
   - `isOnline === false`일 때 → `addToQueue()` 로 큐에 임시 보관
   - `isOnline === true`일 때 → Cloud Run API 직접 호출
2. 네트워크 오류, 지연(Timeout) 시 재시도 로직은 있는가? (`useRetry` 훅 또는 `useOfflineQueue.syncAll()` 활용)
3. 오프라인 큐 보관 대상 필드가 `PerformanceDraft` 타입에 포함되어 있는가?
4. 동기화 결과(성공/중복/실패 건수)를 사용자에게 토스트로 안내하고 있는가?

요구사항이 분명치 않다면 사용자와 위 항목들을 먼저 논의하세요.

## 5. PWA 서비스워커 및 네트워크 감지 패턴

### 네트워크 상태 훅

단순 `navigator.onLine`을 직접 사용하지 않습니다. `useOfflineQueue` 훅의 `isOnline`을 활용하거나, 아래 패턴으로 전역 상태를 관리합니다.

```typescript
// src/hooks/useNetworkStatus.ts
import { useState, useEffect } from 'react';

export function useNetworkStatus() {
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
```

### 서비스워커 업데이트

- **자동 업데이트 모드**: `vite-plugin-pwa`의 `autoUpdate` 활성화를 기본으로 합니다.
- **리로드 프롬프트**: 중요 로직 수정 시 사용자 화면 하단에 "최신 버전이 있습니다. 새로고침하세요" 스낵바(Toast) 로직을 추가합니다.
- **오프라인 폴백**: "오프라인에서 글 작성" 요청 시 `IndexedDB` 또는 `dexie.js` 기반 저장소 로직을 제안하며, UI 변경에 그치지 않고 Firebase Sync 지연(Timeout) 재시도(`useRetry`)도 병행 설계합니다.
