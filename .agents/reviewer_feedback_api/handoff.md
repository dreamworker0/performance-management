# Handoff Report

## 1. Observation
- `api/src/routes/feedbacks.ts` successfully implements mapping `message` -> `content`, uses `requireSuperAdmin` for GET, PATCH, DELETE, and handles `r.organizationId` correctly.
- `api/src/routes/index.ts` registers `feedbacksRouter` at line 52, which is AFTER `router.use(orgGuard)` at line 30.
- `orgGuard` throws a 403 error for any user without an `organizationId` (unless they are a superAdmin).
- Tests in `api/src/__tests__/feedbacks.routes.test.ts` mount `/api/feedbacks` directly on the mock app, entirely bypassing the `orgGuard` middleware, leading to false positives for users without organizations.

## 2. Logic Chain
- According to constraints, users without an organization should be able to submit feedback.
- The global registration of `orgGuard` blocks such users. Because `feedbacksRouter` is registered after `orgGuard`, the POST route is inaccessible to them.
- This defeats the requirement. `feedbacksRouter` must be registered before `orgGuard` but after `authenticate` to ensure the endpoint remains accessible to all authenticated users, including those unassigned to an org.

## 3. Caveats
- No caveats. The issue is a straightforward middleware ordering bug.

## 4. Conclusion
- **Verdict**: REQUEST_CHANGES. The worker needs to fix `api/src/routes/index.ts` by moving the `feedbacks` router registration above `orgGuard`, and optionally fix the tests to reflect this.

## 5. Verification Method
- Ensure `router.use('/feedbacks', feedbacksRouter);` is placed before `router.use(orgGuard);` in `index.ts`.
- Run tests again to verify everything passes.
