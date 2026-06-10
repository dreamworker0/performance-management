# Handoff Report

## 1. Observation
- `api/src/routes/index.ts`의 `router.use(authenticate)` 이후에 `/feedbacks` 라우트가 존재하여 인증 없는 외부 요청에 401 오류가 발생함을 확인했습니다.
- 프론트엔드의 `src/components/common/PublicFeedbackModal.tsx`가 `submitPublicFeedback` Cloud Function을 직접 호출하고 있었습니다.
- `functions/src/submitPublicFeedback.ts` 파일이 시스템 내에 존재하고 있었습니다.

## 2. Logic Chain
1. 인증 없이 동작해야 하는 퍼블릭 피드백의 요구사항에 맞춰, `api/src/routes/index.ts`에서 `authenticate` 미들웨어 상단에 `router.use('/public-feedbacks', publicFeedbacksRouter)`를 추가했습니다.
2. `api/src/routes/publicFeedbacks.ts` 파일을 생성하여 `prisma.feedback.create` 로직을 구현했습니다. 입력 파라미터(`userName`, `userEmail`, `message`)를 데이터베이스 스키마(`authorName`, `authorEmail`, `content`)와 일치하도록 매핑하고, 익명임을 나타내기 위해 `authorUid: 'public-inquiry'`를 부여했습니다.
3. 클라이언트 통신을 위해 `src/lib/api/feedback.ts`에 `createPublicFeedback` 유틸리티 함수를 추가했습니다.
4. `src/components/common/PublicFeedbackModal.tsx`에서 기존 `firebaseFunctions.httpsCallable` 부분을 걷어내고 `createPublicFeedback` 함수로 대체하여 새 API와 연동했습니다.
5. 레거시 코드 정리 차원에서 `functions/src/submitPublicFeedback.ts`를 삭제하고 `functions/src/index.ts`의 익스포트 목록에서 제거했습니다. 기존에 구현된 `generateAndSaveDraft`, `sendFeedbackReply`는 손상 없이 유지되었습니다.

## 3. Caveats
- 새 퍼블릭 피드백 라우트는 Rate Limit가 설정되어 있지 않습니다. 요구사항에 따라 추후 어뷰징 대응이 필요하다면 IP 기반 Rate Limiting을 추가할 수 있습니다.
- 백그라운드 AI 응답(generateAndSaveDraft)은 내부 API(`/feedbacks`)를 통해 이루어지며, publicFeedback 생성 요청 시점에서는 호출되지 않도록 분리했습니다. Public Feedback은 관리자가 수동으로 응답하거나 별도의 처리가 필요할 수 있습니다.

## 4. Conclusion
Public Feedbacks에 대한 클라이언트 - 서버 API 파이프라인(엔드포인트, 프론트엔드 교체, 레거시 삭제) 통합이 정상적으로 완료되었습니다. Public 사용자는 인증 제약 없이 피드백을 등록할 수 있게 되었으며 프론트엔드 모달도 새로운 API를 안정적으로 사용합니다.

## 5. Verification Method
- API 빌드 검증: `cd d:\apps\실적관리프로그램\api && npm run build` (완료됨)
- API 테스트 검증: `cd d:\apps\실적관리프로그램\api && npm test` (완료됨)
- 클라이언트 빌드 검증: `cd d:\apps\실적관리프로그램 && npm run build` (완료됨)
