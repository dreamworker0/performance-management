# Handoff Report: Feedback API Implementation

## 1. Observation
- `api/src/routes/index.ts`: Lines 28-29 globally apply `authenticate` and `orgGuard` middlewares to all subsequent domain routers.
- `api/src/middleware/auth.ts`: Exports `AuthenticatedRequest` (which ensures `req.uid`, `req.organizationId`, `req.role` are populated) and role gates like `requireSuperAdmin`, `requireAdmin`, `requireRole`.
- `api/src/middleware/orgGuard.ts`: Restricts access automatically if an `organizationId` provided in the body/query differs from `req.organizationId` (except for `superAdmin` role).
- `api/prisma/schema.prisma`: Lines 445-474 define the `Feedback` model containing `organizationId`, `authorUid`, `status` (`FeedbackStatus` enum: `unread`, `read`, `in_progress`, `resolved`), `reply`, `category`, `title`, and `content`.
- `api/src/__tests__/categories.routes.test.ts`: Demonstrates the standard testing setup. Lines 6-26 mock Prisma (`vi.mock('../lib/prisma.js')`). Lines 47-62 construct test environments using a `makeApp` helper that explicitly overrides `req.role`, `req.uid`, and `req.organizationId` via middleware to bypass Firebase Auth and test route logic in isolation.

## 2. Logic Chain
1. **Middleware Pipeline**: Since `authenticate` and `orgGuard` are mounted globally, the `api/src/routes/feedbacks.ts` endpoints will inherently receive authenticated context. There's no need to verify Firebase tokens in the router itself.
2. **Validation**: Per `SCOPE.md`, operations require Zod schemas. We must create schemas like `FeedbackCreateSchema` and `FeedbackUpdateSchema` inside the route file and run `Schema.parse(req.body)` to sanitize inputs.
3. **Authorization & Role Gates**: The `Feedback` feature requires isolation. 
   - `GET /`: Should scope the `prisma.feedback.findMany` query. A normal user (e.g. `employee`) should query `where: { organizationId: r.organizationId, authorUid: r.uid }`. Admins/superAdmins can query `where: { organizationId: r.organizationId }`.
   - `POST /`: Input must be enriched with `req.uid` for `authorUid` and `req.organizationId` for `organizationId` securely on the server-side, overriding any client-provided values.
   - `PATCH /:id`: Role gates such as `requireRole('superAdmin', 'admin')` should be enforced if updating administrative fields (`reply`, `status`, `repliedBy`).
4. **Testing Architecture**: The test file `api/src/__tests__/feedbacks.routes.test.ts` must use Vitest. It should export `adminApp` and `userApp` instances using `makeApp`, and test the authorization branches by confirming `403 Forbidden` responses when users access admin actions or other users' feedbacks, and verifying the parameters passed to `vi.mocked(prisma.feedback.findMany)` match the role isolation logic.

## 3. Caveats
- `SCOPE.md` does not strictly clarify whether responding to "Feedback" is a platform-level (`superAdmin`) or organization-level (`admin`) responsibility. The strategy assumes Org Admins can oversee their own organization's feedbacks. If it's strictly a platform-level feature, `PATCH` endpoints should be gated by `requireSuperAdmin`.
- Currently, `Feedback` can optionally belong to an organization (`organizationId String?`), so tests should account for `req.organizationId` being present in normal operations, but allow `superAdmin` to possibly manage cross-org feedbacks if the design calls for it.

## 4. Conclusion
We recommend the following implementation steps for the Implementer agent:
- **`api/src/routes/feedbacks.ts`**: Create the router. Implement `Zod` schemas for body validation. Expose GET, POST, PATCH, and DELETE endpoints with DB queries scoping to `r.organizationId` and role-based `authorUid` constraints.
- **`api/src/routes/index.ts`**: Register the router via `router.use('/feedbacks', feedbacksRouter);` directly under the M1~M2 endpoints.
- **`api/src/__tests__/feedbacks.routes.test.ts`**: Replicate the `makeApp` mock architecture from `categories.routes.test.ts`. Mock `prisma.feedback` and verify successful creation, unauthorized access rejections, and role-based query isolations.

## 5. Verification Method
After implementation, independently verify by:
1. Checking if the codebase compiles: `npx tsc --noEmit` and `npm run lint` in the `api` directory.
2. Executing `npm test feedbacks.routes.test.ts` in the `api` directory to ensure tests run and successfully mock the security branches.
