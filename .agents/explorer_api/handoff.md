# Handoff Report: Feedback API Investigation (Milestone 2)

## 1. Observation
- **API Registration (`api/src/routes/index.ts`)**: Routes are registered after `authenticate` and `orgGuard` middleware. `orgGuard` blocks users without an `organizationId` unless their role is `superAdmin`.
- **Database Schema (`api/prisma/schema.prisma`)**: The `Feedback` model has `id`, `organizationId` (optional), `authorUid`, `authorName`, `authorEmail`, `category`, `title`, `content`, `imageUrls`, `status`, `reply`, etc.
- **Frontend Current Usage**:
  - `src/components/common/FeedbackForm.tsx`: Sends `message`, `imageUrls`, `userEmail`, `userName`, `organizationId`, `authorUid`.
  - `src/components/superAdmin/FeedbackManagement.tsx`: Uses `useFeedbackManagement` which calls `getAllFeedbacks(300)` from firestore. Currently, ONLY `superAdmin` manages feedbacks.
- **Test Setup (`api/src/__tests__/categories.routes.test.ts`)**: Tests use a custom `makeApp({ role, uid, organizationId })` function to simulate auth middleware without calling Firebase Admin directly. `prisma` methods (e.g., `prisma.category.findMany`) are mocked with `vi.mock('../lib/prisma.js')`. Zod schemas provide validation, and role gates (e.g., `requireAdmin`) restrict access.

## 2. Logic Chain
1. **Routing and orgGuard**: If `feedbacksRouter` is registered in `index.ts` after `orgGuard`, any normal user calling `POST /api/feedbacks` must have an `organizationId`. If they don't, they get 403. This is acceptable for active users.
2. **Endpoints & Role Gates**:
   - `POST /`: Allowed for all authenticated users (implied by `authenticate`). Data should map `req.body.message` (or `content`) to Prisma's `content`. `authorUid` and `organizationId` should be inferred from `req`.
   - `GET /`: Restricted to `requireSuperAdmin` because the frontend `FeedbackManagement` is only available to superAdmins. It fetches all feedbacks `prisma.feedback.findMany({ orderBy: { createdAt: 'desc' } })`.
   - `PATCH /:id`: Restricted to `requireSuperAdmin` to update `status` and `reply`.
   - `DELETE /:id`: Restricted to `requireSuperAdmin`.
3. **Testing**: `feedbacks.routes.test.ts` should mock `prisma.feedback` and use `makeApp(superAdminApp)` vs `makeApp(employeeApp)`. Assert that `employeeApp` gets 403 for `GET /`, while `superAdminApp` gets 200. Check Zod validation failures return 400.

## 3. Caveats
- **Users without an Organization**: Users who are stuck on the "Invite Code" screen do not have an `organizationId`. If the frontend allows them to submit feedback, the `POST /api/feedbacks` will fail with 403 from `orgGuard`. If this is required, `POST /api/feedbacks` should be registered **before** `orgGuard` in `index.ts`, or `orgGuard` should have an explicit bypass for it.
- **Payload mapping**: The frontend sends `{ message: string }`, while Prisma expects `{ content: string }`. The API route should gracefully accept `message` and map it to `content`.

## 4. Conclusion
To implement `api/src/routes/feedbacks.ts`:
1. Create `feedbacks.ts` with endpoints `POST /`, `GET /` (superAdmin), `PATCH /:id` (superAdmin), `DELETE /:id` (superAdmin).
2. Use Zod for validation (`content`/`message` is required, `status` enum, etc.).
3. Register the router in `index.ts` (e.g., `router.use('/feedbacks', feedbacksRouter)`). Decide placement relative to `orgGuard` based on the Caveat above.
4. Write `api/src/__tests__/feedbacks.routes.test.ts` utilizing `makeApp` to mock roles and `vi.mock` for Prisma. Ensure `npm test` passes.

## 5. Verification Method
- **Run tests**: Run `npm test` inside the `api` folder and ensure `feedbacks.routes.test.ts` passes.
- **File inspection**: Check `api/src/routes/index.ts` to ensure the route is registered correctly. Check `feedbacks.ts` for Zod schemas and role gates.
