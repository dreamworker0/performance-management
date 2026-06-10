## 2026-06-10T08:55:00+09:00

- 확인된 문제점: Public Feedback 제출 시 로그인 전 유저가 사용할 수 있어야 하지만, 기존 Cloud Function 대신 사용할 새 API가 없었고, 모달도 여전히 Firebase Functions를 참조함.
- `api/src/routes/publicFeedbacks.ts` 생성 및 인증 미들웨어 이전에 경로(`/api/public-feedbacks`) 매핑 완료.
- 프론트엔드 모달 (`PublicFeedbackModal.tsx`)에서 새 API를 호출하도록 수정 (`createPublicFeedback`).
- `functions/src/submitPublicFeedback.ts` 제거 및 index.ts 업데이트.
- 빌드(`npm run build`) 및 `npm test` 통과 확인.
