# Handoff Report: Frontend Integration of Feedback Module

## 1. Observation
- The Cloud Run API for feedbacks is already implemented in `api/src/routes/feedbacks.ts` using Prisma. The model maps the following fields differently than Firestore:
  - `userName` → `authorName`
  - `userEmail` → `authorEmail`
  - `message` → `content`
  - `organizationId` and `organizationName` are directly included in the `Feedback` model.
  - Dates like `createdAt` and `repliedAt` will be returned as ISO strings.
- References to `src/lib/firestore/feedbacks.ts` (or `src/lib/firestore`) were found in:
  - `src/components/common/FeedbackForm.tsx` (`createFeedback`)
  - `src/components/superAdmin/SuperAdminLayout.tsx` (`getUnreadFeedbacksCount`)
  - `src/components/superAdmin/operations/useOperationsData.ts` (`getUnreadFeedbacksCount`)
  - `src/hooks/useFeedbackManagement.ts` (`getAllFeedbacks`, `updateFeedback`, `deleteFeedback`, `getOrganization`)
- Firebase Cloud Functions (`functions/src/sendFeedbackReply.ts` and `functions/src/regenerateFeedbackDraft.ts`) are currently directly querying and mutating the **Firestore `feedbacks` collection**.

## 2. Logic Chain
1. To deprecate Firestore feedbacks, all frontend code importing from `src/lib/firestore/feedbacks.ts` must point to the new `src/lib/api/feedback.ts`.
2. Because the API returns different field names (`authorName`, `authorEmail`, `content`) and includes `organizationName` out-of-the-box:
   - UI components (`FeedbackItem.tsx`, `FeedbackManagement.tsx`) and hooks (`useFeedbackManagement.ts`) need to be updated to consume the new field names.
   - We no longer need to manually fetch `organizationName` via `getOrganization`.
   - The `getTime` helper in `useFeedbackManagement.ts` must be updated to parse ISO string dates instead of Firestore timestamps.
3. `FeedbackForm.tsx` only needs to send `message` and `imageUrls`. The Cloud Run API extracts `organizationId` and user details from the authenticated request (`req.uid`).
4. Since `api/src/routes/feedbacks.ts` doesn't have a dedicated `/count` endpoint, `getUnreadFeedbacksCount` can be implemented by fetching `GET /api/feedbacks?status=unread` and returning its `.length`.
5. Since the new data lives in PostgreSQL, the existing Cloud Functions `sendFeedbackReply` and `regenerateFeedbackDraft` will no longer work, as they read/write to Firestore. Their logic must be migrated to the Cloud Run API (`api/src/routes/feedbacks.ts`), and the new endpoints should be wrapped in `src/lib/api/feedback.ts`.

## 3. Caveats
- The Cloud Run API `PATCH /api/feedbacks/:id` endpoint currently updates the database but **does not** send FCM push notifications or emails like the old `sendFeedbackReply` Cloud Function did. The implementer must add this notification logic to the Cloud Run API (or create a new `POST /api/feedbacks/:id/reply` endpoint).
- A proper `GET /api/feedbacks/count` endpoint should ideally be added to the backend for performance, instead of fetching all unread feedbacks.

## 4. Conclusion
The implementation of `src/lib/api/feedback.ts` should look like this:

```typescript
import { apiFetch } from './client';
import type { Feedback, CreateFeedbackData } from '../../types/feedback';

export function createFeedback(data: Pick<CreateFeedbackData, 'message' | 'imageUrls'>): Promise<Feedback> {
    return apiFetch<Feedback>('/feedbacks', {
        method: 'POST',
        body: JSON.stringify(data),
    });
}

export function getAllFeedbacks(): Promise<Feedback[]> {
    return apiFetch<Feedback[]>('/feedbacks');
}

export function updateFeedback(id: string, data: Partial<Feedback>): Promise<Feedback> {
    return apiFetch<Feedback>(`/feedbacks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
    });
}

export function deleteFeedback(id: string): Promise<void> {
    return apiFetch<void>(`/feedbacks/${id}`, {
        method: 'DELETE',
    });
}

export async function getUnreadFeedbacksCount(): Promise<number> {
    const feedbacks = await apiFetch<Feedback[]>('/feedbacks?status=unread');
    return feedbacks.length;
}

// These should map to new Cloud Run API endpoints replacing the Cloud Functions
export function regenerateFeedbackDraft(feedbackId: string): Promise<any> {
    return apiFetch<any>(`/feedbacks/${feedbackId}/draft`, { method: 'POST' });
}

export function sendFeedbackReply(feedbackId: string, replyText: string): Promise<any> {
    return apiFetch<any>(`/feedbacks/${feedbackId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ replyText }),
    });
}
```

UI changes needed:
- **`src/components/superAdmin/FeedbackItem.tsx`**: Update `fb.userName` → `fb.authorName`, `fb.userEmail` → `fb.authorEmail`, `fb.message` → `fb.content`.
- **`src/components/superAdmin/FeedbackManagement.tsx`**: Update `deleteTarget.userName` → `deleteTarget.authorName`.
- **`src/hooks/useFeedbackManagement.ts`**: Update imports, remove `getOrganization` mapping, update `getTime` to handle string dates, update the properties mapping in `groupedFeedbacks`, and update `handleSendReply` / `handleRegenerateDraft` to call the new API wrappers instead of `httpsCallable`.
- **`src/components/common/FeedbackForm.tsx`**: Update `createFeedback` import and simplify payload to just `message` and `imageUrls`.

## 5. Verification Method
1. Ensure the app compiles (`npm run build`).
2. Run standard lint and type checks (`npm run lint`, `npx tsc --noEmit`).
3. Manually test creating a feedback as an employee and verifying it appears in the Super Admin feedback management page.
4. Verify that unread feedback counts display correctly on the sidebar.
5. Manually test that sending a reply from the admin dashboard successfully triggers the new API (and any notification logic ported to the backend).
