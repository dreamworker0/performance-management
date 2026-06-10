# Scope: Milestone 2: API Implementation & Tests

## Architecture
- `api/src/routes/feedbacks.ts`: API router for Feedback features. Validation via Zod, authorization via role gates, and isolation by `organizationId`.
- `api/src/routes/index.ts`: Register the `feedbacks` router.
- `api/src/__tests__/feedbacks.routes.test.ts`: Tests for the Feedback API.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | Feedback API & Tests | Create routes, register them, write tests | none | DONE |

## Interface Contracts
### API ↔ Frontend
- Expected API route: `/api/feedbacks`
- Operations: POST (create), GET (list), PATCH (update), DELETE (delete)
- Validation: Zod schemas
- Authorization: `organizationId` isolation, `requireAdmin` or other role gates
