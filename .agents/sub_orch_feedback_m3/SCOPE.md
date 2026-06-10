# Scope: Milestone 3 Frontend Integration

## Architecture
- Replace direct Firestore access with Cloud Run API calls via `src/lib/api/feedback.ts` wrapper.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | M3 Frontend | Deprecate `src/lib/firestore/feedback.ts`, create `src/lib/api/feedback.ts`, update `src/components/superAdmin/FeedbackManagement.tsx` and other UI components | API endpoints | DONE |

## Interface Contracts
### Frontend UI ↔ API
- UI components will call wrapper functions in `src/lib/api/feedback.ts`.
- The wrapper functions will make standard HTTP requests to the Cloud Run API.
- All Firestore queries related to Feedback must be removed.
