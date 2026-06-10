# Handoff Report: Milestone 3 Frontend Integration for Feedback

## 1. Observation
- `src/lib/firestore/feedbacks.ts` (and its exports in `src/lib/firestore/index.ts`) handles Firestore logic for Feedbacks via functions: `createFeedback`, `getUnreadFeedbacksCount`, `getAllFeedbacks`, `updateFeedback`, `deleteFeedback`.
- The `Feedback` type in `src/types/feedback.ts` has `createdAt?: TimestampField`.
- `src/components/common/FeedbackForm.tsx` calls `createFeedback` to submit new feedbacks.
- `src/components/superAdmin/SuperAdminLayout.tsx` and `src/components/superAdmin/operations/useOperationsData.ts` call `getUnreadFeedbacksCount` to display unread badge counts.
- `src/hooks/useFeedbackManagement.ts` uses `getAllFeedbacks`, `updateFeedback`, `deleteFeedback`, and `getOrganization`.
- The `getTime(fb: Feedback)` function in `useFeedbackManagement.ts` assumes `createdAt` is a Firestore Timestamp (`toMillis` or `seconds`) and returns `0` if it is a string.
- `src/lib/dateUtils.ts` (`formatTimestampFull` etc.) already gracefully parses ISO string timestamps.
- Backend API `api/src/routes/feedbacks.ts` provides `POST /`, `GET /`, `PATCH /:id`, and `DELETE /:id` but does NOT have a dedicated `/unread-count` endpoint.
- Cloud Functions `sendFeedbackReply` and `regenerateFeedbackDraft` (called via `httpsCallable` in `useFeedbackManagement.ts`) still update **Firestore directly**.

## 2. Logic Chain
1. To fulfill the "deprecate `src/lib/firestore/feedback.ts`" and "replace direct Firestore access" requirement, we need to create a wrapper `src/lib/api/feedback.ts` using `apiFetch` from `src/lib/api/client.ts`.
2. Because the backend doesn't have an `unread-count` endpoint, the `getUnreadFeedbacksCount` wrapper can concurrently fetch `/api/feedbacks?status=unread` and `/api/feedbacks?status=in_progress` and return their combined array lengths.
3. `src/hooks/useFeedbackManagement.ts` needs to be updated to import from `src/lib/api/feedback` instead of `firestore`. Additionally, since it needs organization names, it should use `getOrganizations()` from `src/lib/api/organizations.ts` to map `orgId`s instead of Firestore's `getOrganization(id)`.
4. When `apiFetch` is used, the `createdAt` field comes back as an ISO string. The `getTime(fb)` function inside `useFeedbackManagement.ts` must be updated to handle string timestamps (e.g. `typeof t === 'string' ? new Date(t).getTime() : ...`), otherwise sorting will break.
5. The UI components themselves (`FeedbackManagement.tsx`, `FeedbackItem.tsx`) don't require structural changes since date formatting utilities (`src/lib/dateUtils.ts`) already support ISO strings. We just need to update import paths.
6. **Data Inconsistency Risk**: Since Cloud Functions `sendFeedbackReply` and `regenerateFeedbackDraft` update Firestore but the new API fetches from PostgreSQL, any replies or AI drafts generated will not persist when the frontend refreshes from the Cloud Run API.

## 3. Caveats
- **Cloud Functions vs PostgreSQL Sync**: Calling the existing Cloud Functions (`sendFeedbackReply`, `regenerateFeedbackDraft`) will mutate Firestore, not the new PostgreSQL database. The UI updates locally instantly, but a page reload will wipe the update because PostgreSQL doesn't have it. These functions should either be migrated to Cloud Run API endpoints (e.g., `POST /api/feedbacks/:id/reply`) or the Cloud Functions must be updated to write to PostgreSQL. This is outside the strict scope of UI wrapper replacement, but vital for proper functionality.

## 4. Conclusion
To integrate the frontend with the Cloud Run API for the Feedback module:
1. **Delete** `src/lib/firestore/feedbacks.ts` and remove its exports from `src/lib/firestore/index.ts`.
2. **Create** `src/lib/api/feedback.ts` containing the `apiFetch` wrapper functions (`createFeedback`, `getUnreadFeedbacksCount`, `getAllFeedbacks`, `updateFeedback`, `deleteFeedback`).
3. **Update Imports** in `FeedbackForm.tsx`, `SuperAdminLayout.tsx`, and `useOperationsData.ts` to use `src/lib/api/feedback.ts`.
4. **Update** `useFeedbackManagement.ts`:
   - Replace Firestore imports with API imports (`feedback` and `organizations`).
   - Fix `getTime()` to parse ISO date strings from PostgreSQL.
   - Refactor `getOrganization(id)` loop to map over `getOrganizations()`.
5. **Escalate** the Cloud Function data inconsistency issue to the backend/fullstack implementer.

## 5. Verification Method
1. Ensure the project builds successfully (`npm run build`).
2. Run Type Checks (`npx tsc --noEmit`).
3. Load the SuperAdmin UI and confirm Feedback listing is fetched from `GET /api/feedbacks` and correctly sorted.
4. Verify "Regenerate AI Draft" and "Send Reply" actions to check if data inconsistency appears upon page refresh.
