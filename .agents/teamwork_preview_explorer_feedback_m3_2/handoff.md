# Handoff: Feedback Module API Integration (Milestone 3)

## 1. Observation
- The scope requires replacing direct Firestore access with Cloud Run API calls via a new wrapper `src/lib/api/feedback.ts`.
- `grep_search` reveals that Firestore feedback logic is imported and used in the following files:
  - `src/components/common/FeedbackForm.tsx`: uses `createFeedback`
  - `src/components/superAdmin/SuperAdminLayout.tsx`: uses `getUnreadFeedbacksCount`
  - `src/components/superAdmin/operations/useOperationsData.ts`: uses `getUnreadFeedbacksCount`
  - `src/hooks/useFeedbackManagement.ts`: uses `getAllFeedbacks`, `updateFeedback`, `deleteFeedback`
  - `src/lib/firestore/index.ts`: re-exports feedback functions from `feedbacks.ts`.
- The Cloud Run API (`api/src/routes/feedbacks.ts`) implements REST endpoints (`POST /`, `GET /` (status query supported), `PATCH /:id`, `DELETE /:id`) and returns JSON where timestamps (like `createdAt`) are ISO strings rather than Firestore `Timestamp` objects.
- In `src/hooks/useFeedbackManagement.ts`, there is a local `getTime(fb: Feedback)` function that strictly expects Firestore timestamps (`toMillis` or `seconds`). This will break when using the Cloud Run API.
- The `sendFeedbackReply` and `regenerateFeedbackDraft` features are currently implemented as Firebase `httpsCallable` Cloud Functions, not direct Firestore queries.

## 2. Logic Chain
1.  **API Wrapper Creation**: We need to create `src/lib/api/feedback.ts` that uses `apiFetch` from `src/lib/api/client.ts`. It will expose `createFeedback`, `getUnreadFeedbacksCount`, `getAllFeedbacks`, `updateFeedback`, and `deleteFeedback` with the exact same signatures as the old Firestore equivalents to minimize UI changes.
2.  **`getUnreadFeedbacksCount` Implementation**: Since there is no dedicated `/count` API endpoint, we can use `apiFetch<Feedback[]>('/feedbacks?status=unread')` and return the array length. This matches the backend capabilities while providing the required data.
3.  **Timestamp Parsing Fix**: Because API returns `createdAt` as an ISO string, the local `getTime` function in `useFeedbackManagement.ts` must be updated. We should use `parseTimestampToDate(fb.createdAt)?.getTime() || 0` imported from `../lib/dateUtils` to handle both old Firestore objects (if any linger) and new ISO strings seamlessly.
4.  **Import Replacements**: All files importing from `lib/firestore/feedbacks` or `lib/firestore` (for feedback methods) must point to `lib/api/feedback`.
5.  **Clean up**: `src/lib/firestore/index.ts` must remove its export block for `feedbacks`, and `src/lib/firestore/feedbacks.ts` should be deleted.

## 3. Caveats
- **Missing `/count` Endpoint**: Fetching all unread feedbacks via `GET /api/feedbacks?status=unread` just to get the count might be inefficient if there are thousands of unread feedbacks. If performance becomes an issue, a dedicated `GET /api/feedbacks/unread-count` endpoint should be added to the Cloud Run API.
- **Cloud Functions for Reply/AI**: `sendFeedbackReply` (which handles emails and FCM pushes) and `regenerateFeedbackDraft` are currently Firebase Callable functions. They do not do "direct Firestore access" from the frontend, so they technically pass the criteria, but they still exist outside the Cloud Run API ecosystem. For now, they should remain as `httpsCallable` calls until the backend migrates them to the Cloud Run API.
- **Limit in `getAllFeedbacks`**: The current frontend hook calls `getAllFeedbacks(300)`. The Cloud Run API `GET /api/feedbacks` does not currently accept a `limit` query param and will simply return all feedbacks matching the status.

## 4. Conclusion
To complete Milestone 3 Frontend Integration for the Feedback module, create `src/lib/api/feedback.ts` as a wrapper around the Cloud Run API using `apiFetch`. Update all 4 frontend components/hooks to import from this new API wrapper instead of the Firestore one. Critically, update the `getTime` sorting helper in `useFeedbackManagement.ts` to use `parseTimestampToDate` so it doesn't break when receiving ISO string timestamps from the API. Finally, clean up `src/lib/firestore/index.ts` and delete `src/lib/firestore/feedbacks.ts`.

## 5. Verification Method
- **Implementation**: Inspect the new `src/lib/api/feedback.ts` to ensure all 5 functions are correctly mapped to `apiFetch`.
- **Search**: Run `grep -r "firestore/feedback" src/` and ensure zero results remain.
- **Test**: Run `npm run lint` and `npm run build` to ensure no type errors (especially regarding `CreateFeedbackData` and `getTime`).
- **Runtime**: Open the Feedback Management page as a super admin and confirm that the list loads properly (testing `getAllFeedbacks` and the updated `getTime` sorting) and that badges show the correct count.
