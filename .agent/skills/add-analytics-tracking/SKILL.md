---
name: "add-analytics-tracking"
description: "주요 사용자 행동(실적 저장·이용자 등록·출석 체크 등)을 추적하는 로깅 패턴. 이 앱에 실제로 연결된 Firebase Analytics(logEvent, 지연·nullable)와 Sentry breadcrumb/measurement를 사용한다."
---

# add-analytics-tracking 가이드

주요 비즈니스 플로우와 이탈 지점을 모니터링하기 위해 통일된 형태로 추적 코드를 심는다.

## 0. ⚠️ 이 앱에 실제로 있는 추적 수단만 쓴다
검증된 사실(짐작 금지):
- **GA4 / gtag.js 는 없다.** `gtag(...)` 전역도, `react-ga`류 라이브러리도 쓰지 않는다.
- **Firebase Analytics 는 있다.** 단, 번들 최적화를 위해 **지연 초기화**되고 인스턴스가 **없을 수 있다**. [src/lib/firebase.ts](../../../src/lib/firebase.ts)의 `getAnalyticsInstance()`가 초기화된 인스턴스 또는 `null`을 반환한다. 이벤트 전송은 `firebase/analytics`의 `logEvent`(동적 import)로 한다.
- **Sentry(`@sentry/react`) 는 있다.** [src/lib/sentry.ts](../../../src/lib/sentry.ts)가 `captureError`, `setSentryUser`를 export하고, `Sentry.addBreadcrumb`로 사용자 행동 자취를 남길 수 있다. Web Vitals(LCP/CLS/INP…)는 이미 자동 수집되어 `Sentry.setMeasurement`로 전송된다.
- 현재 **중앙 tracking 유틸(`src/lib/tracking.ts`)은 없다.** 유일한 실사용 예가 [src/components/common/InstallPrompt.tsx](../../../src/components/common/InstallPrompt.tsx)의 `logPwaEvent` 인라인 헬퍼다. 반복 사용이 필요해지면 그 패턴을 공용 헬퍼로 추출한다.

## 1. 안전 로깅 헬퍼 (InstallPrompt 실사용 패턴)
Analytics 인스턴스가 없거나 로드 실패해도 메인 로직이 절대 깨지지 않도록 격리한다.

```typescript
// Firebase Analytics + Sentry breadcrumb에 안전하게 기록
import * as Sentry from '@sentry/react';

export function logUserAction(actionName: string, payload?: Record<string, unknown>) {
  // 1) Sentry breadcrumb — 에러 발생 시 직전 행동을 추적 (동기·항상 안전)
  Sentry.addBreadcrumb({
    category: 'user_action',
    message: actionName,
    data: payload,
    level: 'info',
  });

  // 2) Firebase Analytics — 지연 초기화 + nullable이라 동적 import & null 가드 필수
  try {
    import('../lib/firebase').then(({ getAnalyticsInstance }) => {
      const analytics = getAnalyticsInstance();
      if (!analytics) return; // 아직 초기화 전이거나 미지원 환경
      import('firebase/analytics').then(({ logEvent }) => {
        logEvent(analytics, actionName, payload);
      }).catch(() => {});
    }).catch(() => {});
  } catch { /* Analytics 미사용 환경 무시 */ }
}
```
> `import { analytics } from '../lib/firebase'` 같은 **정적 named import는 없다** — 반드시 `getAnalyticsInstance()`로 받고 `null`을 확인한다.

## 2. 활용 예시 (실적 저장 버튼)
```tsx
import { logUserAction } from '../lib/tracking'; // §1 헬퍼를 추출했다면

function SaveRecordButton({ categoryId, recordType }: { categoryId: string; recordType: string }) {
  const handleClick = async () => {
    logUserAction('save_performance_record', { categoryId, recordType });
    // 본래 수행할 실적 저장 로직 (src/lib/api/performance.ts) 진행
  };
  return <button onClick={handleClick}>실적 저장</button>;
}
```
도메인 이벤트 이름 예: `save_performance_record`(실적 저장), `register_client`(이용자 등록), `check_attendance`(출석 체크), `export_statistics_excel`(통계 내보내기).

## 3. 에이전트 행동 지침
- 새 페이지 플로우나 여러 단계 위저드를 개발할 때 **"단계 전환마다 행동 로그를 추가할까요?"** 라고 사용자에게 확인받는다.
- 추적 코드의 예외는 반드시 격리해 **메인 비즈니스 로직(실적 저장 등)이 절대 실패하지 않게** 한다 (§1의 try/catch·null 가드).
- 에러 자체는 Sentry로 이미 잡힌다 — 추적은 **정상 행동의 맥락(breadcrumb)** 을 남기는 것이 목적이다. 노이즈 에러 필터는 별도로 [src/lib/sentry.ts](../../../src/lib/sentry.ts)에서 다룬다.
- PII(연락처·주소, 이용자 실명 등)를 payload에 담지 않는다. 식별자는 `clientId`/`categoryId` 같은 ID만 사용한다.
