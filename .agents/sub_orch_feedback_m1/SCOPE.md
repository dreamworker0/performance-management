# Scope: Milestone 1: DB Migration & Schema (Feedback)

## Architecture
- Map Firestore `Feedback` collection to Prisma `Feedback` model in PostgreSQL.
- Add one-off migration script `scripts/migrate-feedback.ts`.
- Add `npm run api:db:migrate` script in `package.json` if needed.

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | DB Migration & Schema | Map Prisma schema, migration script, test env | none | DONE |

## Interface Contracts
- `api/prisma/schema.prisma` will contain the new `Feedback` model.
- `scripts/migrate-feedback.ts` will connect to Firestore, read data, and write to PostgreSQL via Prisma.
