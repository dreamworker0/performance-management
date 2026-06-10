# Handoff Report

## 1. Observation
- In `api/src/routes/index.ts`, `router.use('/feedbacks', feedbacksRouter);` is currently registered at line 52. This is *after* `router.use(orgGuard);` which is at line 30.
- In `api/src/middleware/orgGuard.ts` (line 26), `orgGuard` enforces that any user (except `superAdmin`) must have an `organizationId`, otherwise it returns a `403` error.
- In `api/src/__tests__/feedbacks.routes.test.ts` (line 34), the mock app created via `makeApp()` directly mounts the feedbacks router (`app.use('/api/feedbacks', router);`) and completely omits `orgGuard`. This causes the tests to pass locally, masking the bug that occurs in the real application.

## 2. Logic Chain
- Because `feedbacksRouter` is registered after `orgGuard` in `index.ts`, users without an `organizationId` (e.g., new users who haven't entered an invite code) are blocked before they can reach the feedbacks router.
- To allow unassigned users to post feedback, `feedbacksRouter` must be moved *before* `orgGuard`, but *after* `authenticate` in `index.ts`.
- To ensure the unit tests actually verify this middleware integration and prevent future regressions, the test suite should mount the actual `mainRouter` from `index.ts` instead of isolating `feedbacksRouter`.
- Since `index.ts` includes `authenticate` (which would fail in tests due to missing Authorization headers), we must mock `authenticate` to simply pass through, as `makeApp()` already simulates the authenticated state.
- We also need to add an explicit test case for a user with `organizationId: null` to prove that the route is accessible to unassigned users.

## 3. Caveats
- Importing `mainRouter` from `index.ts` in a unit test will evaluate all other route registrations. This is generally safe because `prisma` is already mocked. However, if another router has side effects at the module level, it might require additional mocking.
- If importing `mainRouter` proves problematic, a fallback strategy is to manually mount `orgGuard` in `makeApp()` (e.g., `app.use('/api/feedbacks', router); app.use(orgGuard);`), but this is less ideal as it does not catch future regressions in `index.ts`.

## 4. Conclusion
**Fix Strategy for `index.ts`**:
- Move `router.use('/feedbacks', feedbacksRouter);` to be registered immediately *before* `router.use(orgGuard);` (e.g., around line 29/30).

**Fix Strategy for `feedbacks.routes.test.ts`**:
1. Import `mainRouter` from `../routes/index.js` and update `makeApp()` to use `app.use('/api', mainRouter);` instead of mounting the feedbacks router directly.
2. Partially mock `../middleware/auth.js` to override `authenticate` so it just calls `next()` (leaving `requireSuperAdmin` intact).
3. Create a test app instance for an unassigned user (`organizationId: null`) and write a specific test case verifying that this user can successfully `POST /api/feedbacks` (expecting `201`).

## 5. Verification Method
- **Unit Testing**: Run `npm test -- feedbacks.routes.test.ts` after applying the fixes. The new test for the unassigned user should pass.
- **Regression Check**: Temporarily revert `index.ts` to put `feedbacksRouter` *after* `orgGuard`. Run the tests again; the unassigned user test should fail with a `403` error, proving that the test setup accurately reflects the real middleware stack.
