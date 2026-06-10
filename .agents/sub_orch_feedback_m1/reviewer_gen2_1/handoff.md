## Review Summary

**Verdict**: REQUEST_CHANGES

## Findings

### [Critical] Script Location & Dependency Resolution
- **What**: The script is located at `scripts/migrate-feedback.ts` instead of `api/scripts/migrate-feedback.ts`.
- **Where**: `scripts/migrate-feedback.ts`
- **Why**: The script imports `@prisma/client`. Because it is outside the `api` workspace, Node's module resolution fails to find `@prisma/client` in `api/node_modules`, resulting in `error TS2307: Cannot find module '@prisma/client'`. 
- **Suggestion**: Move the script to `api/scripts/migrate-feedback.ts`.

### [Critical] Firebase Admin Import & Runtime Crash
- **What**: The script uses `import * as admin from 'firebase-admin';`, which causes a runtime error: `Cannot read properties of undefined (reading 'length')` at `admin.apps.length`.
- **Where**: `scripts/migrate-feedback.ts` (Lines 2, 5)
- **Why**: Due to the project's ESM/CJS interop settings, `import * as admin` does not expose the default export correctly. Other scripts in the project correctly use `import admin from 'firebase-admin';`.
- **Suggestion**: Change the import to `import admin from 'firebase-admin';`.

### [Major] Missing Environment Variables Loader
- **What**: The script does not load `.env` variables automatically.
- **Where**: `scripts/migrate-feedback.ts`
- **Why**: Without `import 'dotenv/config';`, Prisma cannot find `DATABASE_URL` (resulting in `PrismaClientInitializationError: Can't reach database server`), and Firebase Admin might not find project credentials. Other scripts in `api/scripts` explicitly load dotenv.
- **Suggestion**: Add `import 'dotenv/config';` at the top of the script.

### [Minor] Memory Constraints on Large Collections
- **What**: The script loads all feedbacks into memory via `await db.collection('feedbacks').get()`.
- **Where**: `scripts/migrate-feedback.ts` (Line 31)
- **Why**: If the collection contains a massive number of documents, this will cause an Out-Of-Memory (OOM) crash.
- **Suggestion**: Since feedbacks are generally small in number, this is acceptable for a one-off script, but consider using `.stream()` or pagination for robustness if the dataset is large.

### [Minor] String Length Boundary Checks
- **What**: No truncation logic for strings that have `VarChar` limits in the schema (e.g., `title` is `@db.VarChar(200)`).
- **Where**: `scripts/migrate-feedback.ts` (Lines 60-65)
- **Why**: If a rogue Firestore document has a title > 200 characters, Prisma will throw a `P2000` (value too long) error.
- **Suggestion**: The script's `try-catch` block safely skips failing rows, but explicit truncation (e.g., `data.title?.substring(0, 200)`) would prevent skipped rows.

## Verified Claims
- **Robust Date Parsing**: Verified. The `parseDate` function safely handles Firestore Timestamps, JS Dates, Date strings, and nullish values.
- **Type Safety**: Verified. Arrays are checked with `Array.isArray()`, enums are validated against allowed string arrays, and numbers are validated using `typeof`.
- **FK Constraint Handling**: Verified. The script fetches valid `Organization` IDs into memory and clears `organizationId` if it doesn't exist, correctly preventing PostgreSQL foreign key violations.

## Conclusion
The DB schema correctly models the `Feedback` entity and constraints. However, the migration script cannot be executed as-is due to its location, import styles, and missing dotenv config. Please move the script to `api/scripts/` and apply the import fixes to ensure it executes successfully.
