# Handoff Report - Milestone 3 Frontend Integration (Feedback Module)

## 1. Observation
- Firestore(`feedbacks` 컬렉션)에 의존하던 기존의 피드백 생성, 관리 로직을 모두 Express 기반 Cloud Run API(`api/src/routes/feedbacks.ts`)로 이관하는 작업을 진행했습니다.
- 프론트엔드에서는 `src/lib/firestore/feedbacks.ts` 대신 `src/lib/api/feedback.ts` 래퍼 함수를 사용하도록 `useFeedbackManagement`, `FeedbackForm`, `useOperationsData` 등을 변경했습니다.
- 이전 Firestore의 Timestamp 객체 대신 백엔드에서 반환하는 ISO 8601 Date 문자열을 프론트엔드의 `FeedbackItem.tsx`에서 적절히 파싱하도록 UI 로직을 업데이트했습니다.
- 백엔드 빌드 시 발생한 `firebase-admin`의 `App` 타입 오류 및 `shared/faqData.ts`의 `rootDir` 벗어남 오류를 식별하여 수정했습니다.
- 사용되지 않는 Firestore Cloud Functions(`generateFeedbackDraft`, `regenerateFeedbackDraft`, `sendFeedbackReply`) 코드를 삭제했습니다.

## 2. Logic Chain
1. **백엔드 로직 포팅**: Cloud Functions에 있던 피드백 답변 발송 로직, Gemini AI를 이용한 답변 초안 생성 로직을 각각 `POST /:id/reply` 및 `POST /:id/draft` 라우트로 포팅했습니다. 신규 피드백 접수 시 동작하는 AI 초안 생성 로직 역시 `POST /` 내에서 비동기로 실행되도록 통합했습니다.
2. **프론트엔드 의존성 제거**: 더 이상 사용되지 않는 `src/lib/firestore/feedbacks.ts`를 완전히 삭제하고, `src/lib/firestore/index.ts`에서도 export를 제거하여 프로젝트 내에 Firestore Feedbacks 참조가 없도록 만들었습니다.
3. **빌드 오류 수정**:
   - `firebase-admin`에서 `getFirestore()`와 `getMessaging()`을 초기화할 때, 모듈 전체가 아닌 `admin.app()`을 넘기도록 수정하여 TS2769, TS2345 에러를 해결했습니다.
   - `api/src/routes/feedbacks.ts` 내부에서 `rootDir`(`api/src`) 바깥에 있는 `shared/faqData.ts`를 참조하면서 발생한 TS6059 에러를 해결하기 위해, `api/src/lib/faqData.ts` 복사본을 생성하고 해당 경로를 참조하도록 변경했습니다.
4. **빌드 검증**: 프론트엔드 루트와 `api` 백엔드 폴더 양쪽 모두에서 `npm run build`를 실행하여 깨끗하게 통과함을 확인했습니다.

## 3. Caveats
- `POST /api/feedbacks`에서 신규 피드백 생성 후 백그라운드 함수 `generateAndSaveDraft`가 비동기적으로(Promise 체인 없이) 실행됩니다. Vercel이나 Firebase Functions와 달리 Cloud Run(Express) 환경 특성상 서버 프로세스가 셧다운되거나 재시작되는 경우 간헐적으로 초안 생성이 중단될 위험이 있습니다.
- 백엔드에 `api/src/lib/faqData.ts`를 복사하여 만들었으므로, 추후 FAQ 업데이트 시 프론트엔드의 `shared/faqData.ts`와 백엔드의 `api/src/lib/faqData.ts`를 동시에 수정해야 합니다.

## 4. Conclusion
Feedback 모듈의 Frontend/Backend 통합 마이그레이션 작업이 완료되었습니다. Cloud Functions 제거, Firestore 의존성 탈피, REST API 포팅, 그리고 전체 시스템 빌드 검증을 모두 성공적으로 마쳤습니다.

## 5. Verification Method
1. 백엔드 빌드 확인:
   \`\`\`bash
   cd api
   npm run build
   \`\`\`
2. 프론트엔드 애플리케이션 빌드 확인:
   \`\`\`bash
   npm run build
   \`\`\`
두 빌드 모두 에러 없이 통과됨을 확인하실 수 있습니다.
