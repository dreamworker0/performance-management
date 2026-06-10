# Feedback API 버그 원인 분석 및 수정 전략 (Handoff Report)

## 요약
`index.ts`에서 `feedbacks` 라우터가 `orgGuard` 뒤에 등록되어 소속 기관이 없는 사용자(`organizationId: null`)의 피드백 제출이 403 에러로 차단되고 있었습니다. 또한 테스트 환경에서 `orgGuard`가 모킹 앱(`makeApp`)에 포함되지 않아 이 버그를 감지하지 못했습니다. `index.ts` 라우터 등록 순서를 변경하고 테스트 코드를 보강해야 합니다.

## 1. Observation (관찰 결과)
1. **`api/src/routes/index.ts`**: 30번 라인에서 `router.use(orgGuard);`가 글로벌하게 적용된 후, 52번 라인에서 `router.use('/feedbacks', feedbacksRouter);`가 등록됩니다.
2. **`api/src/middleware/orgGuard.ts`**: 26~29번 라인에서 `if (!r.organizationId)` 조건에 걸려, `superAdmin`이 아닌 사용자가 `organizationId`가 없으면 `403 Forbidden` (`기관에 소속되어 있지 않습니다. 초대 코드를 입력해주세요.`) 예외를 발생시킵니다.
3. **`api/src/routes/feedbacks.ts`**: POST 외의 라우트(GET, PATCH, DELETE)는 63, 84, 121번 라인에 `requireSuperAdmin` 미들웨어가 개별 적용되어 있어 권한 제어가 독립적으로 동작합니다.
4. **`api/src/__tests__/feedbacks.routes.test.ts`**: 27~37번 라인의 `makeApp` 함수에서 `router`(feedbacksRouter)만 마운트하고 `orgGuard` 미들웨어는 주입하지 않았습니다. 이로 인해 테스트에서 `orgGuard`의 차단 로직이 우회되어 버그가 발견되지 않았습니다. 또한 `organizationId: null`인 일반 사용자 케이스에 대한 명시적인 테스트가 존재하지 않습니다.

## 2. Logic Chain (추론 과정)
1. **버그 원인**: 미할당 사용자도 피드백을 등록할 수 있어야 하므로, `POST /feedbacks` 요청은 `orgGuard`의 "소속 기관 필수" 검사를 피해야 합니다. 현재는 `orgGuard` 뒤에 라우터가 위치해 있어 무조건 차단됩니다.
2. **라우트 순서 변경**: `index.ts`에서 `feedbacksRouter` 등록을 `orgGuard` 위로 올리면 `orgGuard` 검사를 받지 않게 됩니다. (GET, PATCH, DELETE는 이미 `requireSuperAdmin`으로 보호되므로 `orgGuard`를 거치지 않아도 안전합니다.)
3. **테스트 환경 불일치 해소**: `feedbacks.routes.test.ts`의 `makeApp` 함수가 실제 미들웨어 스택(수정본 기준)을 반영하려면, `app.use('/api/feedbacks', router);` 다음에 `app.use(orgGuard);`가 오도록 구성하여 의도를 명확히 할 수 있습니다. (혹은 미들웨어 분리 구조를 모킹 앱에 명시해야 합니다.)
4. **회귀 방지 테스트 추가**: `organizationId: null`인 가상의 `unassignedApp`을 만들고, 이 사용자가 201 상태 코드로 피드백 생성에 성공하는 테스트 케이스를 명시적으로 추가하여 버그 재발을 막아야 합니다.

## 3. Caveats (주의사항 및 한계)
- `feedbacksRouter` 전체가 `orgGuard`를 우회하게 되지만, 앞서 언급한 대로 조회 및 수정/삭제 라우트는 `requireSuperAdmin` 미들웨어가 이미 방어하고 있으므로 보안 구멍(권한 우회)은 발생하지 않습니다.
- 테스트의 `makeApp`에서 `orgGuard`를 추가하더라도 `/api/feedbacks` 뒤에 위치하게 되므로 테스트 통과 자체에는 영향을 주지 않지만, "실제 환경과 유사한 미들웨어 구조"를 표현하기 위해 포함하는 것이 좋습니다.

## 4. Conclusion (결론 및 수정 전략)
다음과 같이 코드를 수정할 것을 제안합니다 (Read-only 규칙에 따라 직접 구현하지 않음):

1. **`api/src/routes/index.ts` 수정**
   - 52번 라인의 `router.use('/feedbacks', feedbacksRouter);` 코드를 **29번 라인(`router.use(orgGuard);` 바로 위)**으로 이동합니다.
   
2. **`api/src/__tests__/feedbacks.routes.test.ts` 수정**
   - `../middleware/orgGuard.js`에서 `orgGuard`를 import 합니다.
   - `makeApp` 함수 내에 `app.use(orgGuard);`를 `app.use('/api/feedbacks', router);` **아래**에 배치하여 실제 `index.ts`의 의도된 미들웨어 흐름을 반영합니다.
   - `const unassignedApp = makeApp({ role: 'employee', uid: 'unassigned-uid', organizationId: null });` 인스턴스를 생성합니다.
   - `POST /api/feedbacks` 블록에 `it('소속 기관이 없는(organizationId: null) 사용자도 피드백을 생성할 수 있다', ...)` 테스트 케이스를 추가하고, `unassignedApp`을 이용해 201 상태 코드 반환 여부를 검증합니다.

## 5. Verification Method (검증 방법)
- 구현 후 `npm test` 또는 `npx vitest api/src/__tests__/feedbacks.routes.test.ts` 명령어를 실행하여 새로 추가된 `unassignedApp` 테스트가 정상 통과하는지 확인합니다.
- 테스트 통과 시 실제 API도 `organizationId`가 없는 사용자의 피드백을 정상 접수할 수 있음을 의미합니다.
