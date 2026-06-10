# Handoff Report

## 1. Observation
- `src/lightEntry.tsx`에서 `InstallPrompt`, `IOSInstallPrompt`, 그리고 `<Routes>`가 동일한 하나의 `<Suspense>` 경계 내부에 배치되어 있었습니다. 이로 인해 이들 중 하나라도 비동기 로드 중일 때 나머지 라우트의 렌더링이 차단되는 현상이 존재했습니다.
- `src/components/common/InstallPrompt.tsx` 파일 최상단에서 `import { getAnalyticsInstance } from '../../lib/firebase';`를 통해 정적 임포트를 수행하고 있었습니다. 이는 해당 컴포넌트가 로드될 때 `firebase` 전체 모듈을 메인 번들 파싱 타이밍에 강제로 당겨오게 만들어, 경량 엔트리포인트라는 취지를 퇴색시키고 있었습니다.

## 2. Logic Chain
- `lightEntry.tsx`에서 `Suspense`를 나누어 해결했습니다. 메인 앱이 렌더링될 `<Routes>` 용의 `<Suspense>`와 `IOSInstallPrompt`, `InstallPrompt` 용의 `<Suspense fallback={null}>` 블록을 각각 분리하여, 서로의 로딩(Chunk loading)이 블로킹되지 않도록 병렬화했습니다.
- `InstallPrompt.tsx`의 정적 임포트를 제거했습니다. 해당 기능이 동작해야 하는 시점(이벤트 트래킹 시점)인 `logPwaEvent` 함수 내부에 동적 임포트 구문(`import('../../lib/firebase')` 및 `import('firebase/analytics')`)을 적용했습니다. 이를 통해 컴포넌트 마운트 초기 단계에서 파이어베이스 라이브러리가 로드되는 현상을 막았습니다.
- 추가로 ESLint의 다른 오류(안 쓰이는 변수 `currentMonth`, 기타 `.agents/` 스크립트에서의 노드 전역변수 오류)도 수정해 빌드 무결성을 확보했습니다.

## 3. Caveats
- `InstallPrompt.tsx`에서의 변경 사항은 FCM 토큰 저장과는 무관하며, 단순히 PWA 설치 배너와 관련된 Analytics 트래킹 이벤트입니다. 필요한 시점에 Firebase가 동적 로딩되므로 기능 상실은 없으나, 네트워크가 지연되는 환경에서는 이벤트 발송이 백그라운드에서 조금 늦어질 수 있습니다.

## 4. Conclusion
- `InstallPrompt`와 관련된 의존성들이 초기 렌더링 번들을 무겁게 만드는 문제가 모두 해소되었습니다. `<Routes>` 로드와 `InstallPrompt` 로드가 격리되어 가벼운 초기 진입점 목표를 달성했습니다. 코드 수정 후 빌드가 에러 없이 처리됨을 확인했습니다. M4.2 Iteration 2 과업 완료 및 리뷰 요청 준비가 끝났습니다.

## 5. Verification Method
- `npm run build`를 실행하여 번들 빌드가 정상적으로 수행됨을 확인했습니다.
- `npm run lint`를 통해 새롭게 도입한 코드 블럭과 프로젝트 전반에서 문법 오류가 없는 것을 확인했습니다.
- 브라우저 환경에서 `lightEntry.tsx`를 통해 앱에 접근 시, 네트워크 탭의 청크가 분할되어 로딩되는 것을 확인할 수 있습니다.
