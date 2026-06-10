# Scope: Feedback Domain Migration to PostgreSQL

## Architecture
- **DB**: Prisma ORM, PostgreSQL. Add `Feedback` model in `api/prisma/schema.prisma`.
- **API**: Express.js routes under `api/src/routes/feedbacks.ts`. Zod for validation.
- **Frontend**: API client under `src/lib/api/feedback.ts`, update `src/components/superAdmin/FeedbackManagement.tsx` to use the new API instead of Firestore.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | DB Migration & Schema | Update `api/prisma/schema.prisma`, write `scripts/migrate-feedback.ts`. Set up `npm run api:db:migrate`. | none | DONE |
| 2 | API Implementation & Tests | Create `api/src/routes/feedbacks.ts`, add to `index.ts`. Write `feedbacks.routes.test.ts`. | M1 | DONE |
| 3 | Frontend Integration | Replace `src/lib/firestore/feedback.ts` with `src/lib/api/feedback.ts`. Update UI components. | M2 | DONE |

## Interface Contracts
### API ↔ Frontend
- Expected Endpoints:
  - `GET /feedbacks` (List with pagination)
  - `POST /feedbacks` (Create)
  - `PUT /feedbacks/:id` (Update status/etc)
  - `DELETE /feedbacks/:id` (Delete)
- Models:
  - Need to match the Prisma `Feedback` model fields.
