# Feedback API (Milestone 2) Investigation Handoff

## 1. Observation
- **Scope**: Implement Feedback API (`GET`, `POST`, `PATCH`, `DELETE`) with Zod validation, `organizationId` isolation, and role gates in `api/src/routes/feedbacks.ts`, register in `index.ts`, and test in `api/src/__tests__/feedbacks.routes.test.ts` (`d:\apps\실적관리프로그램\.agents\sub_orch_feedback_m2\SCOPE.md`).
- **Prisma Model**: The `Feedback` model exists in `api/prisma/schema.prisma` (line 445). It contains fields such as `id`, `organizationId`, `authorUid`, `status`, `reply`, etc.
- **API Setup**: In `api/src/routes/index.ts` (lines 28-29), `authenticate` and `orgGuard` middlewares are globally applied before domain routes. This populates `req.uid`, `req.role`, `req.organizationId` (from `AuthenticatedRequest`) and enforces organization isolation.
- **Routing Pattern**: Existing routes (e.g., `categories.ts`) use Zod for validation (e.g., `const UpdateSchema = z.object({...})`) and helper middlewares like `requireAdmin` or `requireRole` (`api/src/middleware/auth.ts`) for role gates. Query isolation is manually enforced by adding `where: { organizationId: req.organizationId }` to Prisma calls.
- **Testing Setup**: Tests (e.g., `api/src/__tests__/categories.routes.test.ts`) use `vitest`, `supertest`, and `express`. They mock Prisma (`vi.mock('../lib/prisma.js')`) and inject authenticated sessions explicitly via an Express middleware helper (`makeApp({ role, uid, organizationId })`) to simulate security branches.

## 2. Logic Chain
1. **Creation**: `api/src/routes/feedbacks.ts` must export an Express router containing endpoints for `GET /`, `POST /`, `PATCH /:id`, and `DELETE /:id`.
2. **Validation**: Define Zod schemas (e.g., `CreateFeedbackSchema`, `UpdateFeedbackSchema`) to validate `req.body` and `req.query`.
3. **Authorization & Isolation**:
   - For listing and modifying feedbacks, queries must include `organizationId: req.organizationId` (unless the user is a `superAdmin` accessing cross-organizational data).
   - Route-level security should use `requireRole(...)` or inline checks (e.g., verifying `authorUid === req.uid` to allow a regular user to modify or delete their own feedback).
   - Only `admin` or `superAdmin` should be allowed to update fields like `status` and `reply`.
4. **Registration**: In `api/src/routes/index.ts`, `import feedbacksRouter from './feedbacks.js'` and call `router.use('/feedbacks', feedbacksRouter)` after the `orgGuard` middleware.
5. **Testing**: Create `api/src/__tests__/feedbacks.routes.test.ts`. Use the `makeApp` helper pattern to instantiate tests for different user roles (`superAdmin`, `admin`, `employee`). Verify that appropriate HTTP status codes (e.g., `200`, `201`, `403`, `404`) are returned when accessing endpoints based on roles and mock DB results.

## 3. Caveats
- `organizationId` is marked as optional (`String?`) in the Prisma schema for `Feedback`. However, because `orgGuard` is globally applied, all non-`superAdmin` requests will have `organizationId` validated. If cross-organization feedback is needed, it must be handled specifically by checking `req.role === 'superAdmin'`.
- The exact permissions per role are not detailed in `SCOPE.md`. The strategy assumes a standard model where regular users can only access their own feedback, and admins/superAdmins can manage feedback across the organization. The implementer should refine this according to domain rules if necessary.

## 4. Conclusion
The implementation strategy is clear:
- **Router**: Build `api/src/routes/feedbacks.ts` handling CRUD operations using `prisma.feedback`. Use Zod for payloads.
- **Security**: Apply `organizationId` isolation manually in Prisma queries and use `requireRole` or `authorUid` checks for role gates.
- **Index**: Mount the router in `api/src/routes/index.ts`.
- **Tests**: Write `api/src/__tests__/feedbacks.routes.test.ts` leveraging `makeApp()` to test access control logic and Prisma mocks to verify the DB interactions.

## 5. Verification Method
- Code Review: Confirm `api/src/routes/index.ts` has the `/feedbacks` route mounted.
- Code Review: Check `api/src/routes/feedbacks.ts` for Zod validations and `organizationId` presence in all `prisma.feedback` calls.
- Command: Run `npm test feedbacks` inside the `d:\apps\실적관리프로그램\api` directory to verify the tests pass successfully.
