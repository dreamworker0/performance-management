# 1. Observation
- `api/prisma/schema.prisma` lines 452, 453, 458 contain `userName`, `userEmail`, and `message` in the `Feedback` model.
- `scripts/migrate-feedback.ts` uses `// @ts-ignore` at line 37 before `prisma.feedback.upsert`.
- `scripts/migrate-feedback.ts` parses dates assuming they are either Firestore Timestamps or defaults to `new Date()` (lines 26-28). It lacks string format handling.
- `scripts/migrate-feedback.ts` maps `organizationId: data.organizationId || null` blindly, which causes `P2003` foreign key errors if the referenced organization does not exist in Postgres.

# 2. Logic Chain
1. **Normalize schema.prisma**: The `Feedback` model stores `userName`, `userEmail`, and `message` which overlap with `authorName`, `authorEmail`, and `content`. Removing them avoids redundancy.
2. **Restore Type Safety**: Removing `userName`, `userEmail`, and `message` from the upsert payload in `migrate-feedback.ts` will align it with the updated Prisma schema, allowing us to safely remove the `// @ts-ignore`.
3. **Robust Date Parsing**: Firestore `createdAt`, `updatedAt`, `repliedAt` might be stored as ISO strings instead of Timestamps in some historical records. A robust parser should check if `.toDate()` exists, and if not, attempt `new Date(value)` before falling back.
4. **FK Error Handling**: To avoid `P2003` errors, the script should ensure `organizationId` actually exists in the `Organization` table before inserting. Fetching all valid `organizationId`s into a `Set` at the start of the script is an efficient way to validate it.

# 3. Caveats
- After modifying `schema.prisma`, `npx prisma generate` and `npx prisma db push` (or `migrate dev`) must be run to reflect the changes in the generated client and the database.
- If an invalid `organizationId` is found during migration, it will be mapped to `null`. This means the feedback becomes orphaned from its organization but is preserved.

# 4. Conclusion
The Worker should apply the following fixes:
1. In `api/prisma/schema.prisma`, delete `userName`, `userEmail`, and `message` from `model Feedback`.
2. In `scripts/migrate-feedback.ts`:
   - Fetch all valid organization IDs at the beginning: `const validOrgs = new Set((await prisma.organization.findMany({ select: { id: true } })).map(o => o.id));`
   - Use a helper function `parseDate(val)` to handle both `toDate()` and string representations.
   - Set `organizationId` to `data.organizationId` only if `validOrgs.has(data.organizationId)`, otherwise `null`.
   - Remove `// @ts-ignore` and the `userName`, `userEmail`, and `message` assignments from the `upsert` block.
   
# 5. Verification Method
- Run `npx prisma generate` to ensure type safety.
- Run `npx tsc --noEmit` on `scripts/migrate-feedback.ts` to ensure the `@ts-ignore` removal didn't introduce type errors.
- Run the migration script locally using `npx ts-node scripts/migrate-feedback.ts` to confirm no FK errors or missing date errors occur.
