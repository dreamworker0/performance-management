# Feedback API 403 버그 원인 및 해결 전략 보고서

## 1. Observation
- `api/src/routes/index.ts`의 29~30줄을 보면 `router.use(authenticate);` 다음에 `router.use(orgGuard);`가 전역 미들웨어로 등록되어 있습니다.
- `feedbacksRouter`는 `index.ts`의 52줄에 `router.use('/feedbacks', feedbacksRouter);`로 등록되어 있어, `orgGuard`의 영향을 받습니다.
- `api/src/middleware/orgGuard.ts`의 25~29줄에 따르면, `superAdmin`이 아니고 `organizationId`가 없는 사용자의 경우 `403` 에러(`'기관에 소속되어 있지 않습니다. 초대 코드를 입력해주세요.'`)를 반환합니다.
- `api/src/__tests__/feedbacks.routes.test.ts`의 27~37줄 `makeApp` 함수는 `app.use('/api/feedbacks', router);`만 등록할 뿐 `orgGuard`를 미들웨어 스택에 포함하지 않습니다. 이로 인해 테스트 환경이 실제 서버 환경과 일치하지 않아 버그가 감지되지 않았습니다.
- 해당 테스트 파일에는 `organizationId`가 `null`인 일반 사용자(`unassigned user`)에 대한 피드백 작성 POST 테스트 케이스가 누락되어 있습니다.

## 2. Logic Chain
- 일반 사용자가 회원가입 직후 아직 기관에 소속되지 않은 상태(`organizationId: null`)에서 피드백을 작성하려 하면, `orgGuard`가 403을 반환하여 요청이 차단되는 구조입니다.
- 테스트의 `makeApp`이 `orgGuard`를 포함하지 않았기 때문에, `organizationId` 검증 과정이 통째로 생략되어 로컬 단위 테스트에서는 오류가 발생하지 않는 "버그 마스킹(Bug Masking)" 현상이 일어났습니다.
- `feedbacksRouter` 내부의 `GET`, `PATCH`, `DELETE` 엔드포인트는 이미 개별적으로 `requireSuperAdmin` 미들웨어를 사용해 보호받고 있습니다(`superAdmin`은 `orgGuard`를 어차피 통과함). 따라서 `feedbacksRouter` 전체를 `orgGuard`보다 앞쪽으로 배치해도 보안상 문제가 생기지 않으며, 이를 통해 소속 기관이 없는 사용자도 `POST /api/feedbacks` 엔드포인트를 호출할 수 있습니다.
- 단위 테스트가 실제 미들웨어 스택을 반영하게 하려면, `makeApp`에 `orgGuard`를 추가해야 하며, 실제 `index.ts` 수정 사항을 반영해 `orgGuard`가 `feedbacksRouter` **뒤**에 오도록 설정해야 합니다.

## 3. Caveats
- 라우터를 분리하여 독립적으로 단위 테스트하는 방식(Isolated Testing) 특성상, `makeApp`에서 미들웨어 순서를 임의로 조작하면 여전히 `index.ts`의 전체 미들웨어 체인과 100% 동일하다고 보장하기는 어렵습니다.
- 좀 더 근본적으로는 `index.ts` 자체를 대상으로 한 E2E/통합 테스트를 추가해야만 향후 비슷한 라우터 순서 문제를 영구적으로 방지할 수 있습니다.

## 4. Conclusion
문제 해결을 위해 다음 두 파일에 대한 수정 전략을 제안합니다.

1. **`api/src/routes/index.ts` 수정**:
   - 52줄의 `router.use('/feedbacks', feedbacksRouter);`를 29줄의 `router.use(authenticate);` 직후, 그리고 `router.use(orgGuard);` 직전으로 이동합니다.

2. **`api/src/__tests__/feedbacks.routes.test.ts` 수정**:
   - `import { orgGuard } from '../middleware/orgGuard.js';`를 추가합니다.
   - `makeApp` 내부에 `app.use(orgGuard);`를 추가하되, 실제 수정될 `index.ts`의 체인을 반영하여 `app.use('/api/feedbacks', router);` 다음에 위치시킵니다.
   - `organizationId: null`인 `unassignedApp` 변수를 생성합니다:
     ```typescript
     const unassignedApp = makeApp({ role: 'employee', uid: 'unassigned-uid', organizationId: null });
     ```
   - 해당 사용자가 정상적으로 피드백을 POST할 수 있는지 확인하는 테스트 케이스를 추가합니다.

## 5. Verification Method
- 수정 전, 테스트 코드(`feedbacks.routes.test.ts`)에 위 제안대로 `unassignedApp` 케이스와 `makeApp` 내 `orgGuard`를 먼저 추가합니다. 이 상태에서 프로젝트 테스트 명령어(예: `npm test` 또는 `npm run test -- feedbacks.routes.test.ts`)를 실행하면 `403` 에러가 발생하며 기존의 마스킹된 버그가 노출되어 테스트가 실패해야 합니다.
- 그다음 `index.ts`의 라우터 위치를 `orgGuard` 위쪽으로 수정합니다.
- 다시 단위 테스트를 실행하여 모든 테스트가 `201 Created`를 반환하며 통과하는지 검증합니다.
