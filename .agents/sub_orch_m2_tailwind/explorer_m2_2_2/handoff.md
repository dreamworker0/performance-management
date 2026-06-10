# Tailwind v4 syntax update for React Components

## 1. Observation
- `grep_search` for `flex-shrink-` revealed widespread usage of `flex-shrink-0` (e.g., `src/components/admin/CategoryLevelPolicySettings.tsx:132`, `ClientBulkUploadModal.tsx`, `HolidayManager.tsx:105`, and over 46 other places).
- `grep_search` for `outline-none` and `focus:outline-none` showed multiple occurrences (e.g., `src/components/admin/AdminLayout.tsx:208`, `src/components/employee/NutritionistDailyLogPage.tsx:201`, `src/components/auth/FAQPage.tsx:152`).
- `grep_search` for `h-screen`, `min-h-screen`, and `w-screen` returned exactly 23 matches for `min-h-screen` and 2 for `h-screen` (e.g., `src/App.tsx:47`, `src/components/admin/AdminLayout.tsx:162`, `src/components/auth/LoginPage.tsx:38`).
- `grep_search` for the standalone `transform` utility class returned 30 results (e.g., `src/components/admin/AdminLayout.tsx:172` and `210`, `src/components/employee/EmployeeLayout.tsx:266`).
- `grep_search` for deprecated v3 opacity utilities (`bg-opacity-*`, `text-opacity-*`, `border-opacity-*`) and deprecated properties like `flex-grow`, `overflow-ellipsis` yielded no results.
- `grep_search` for arbitrary calc values (`\[calc\(.*\)\]`) and arbitrary CSS variable variants (`\[--.*\]`) yielded no results.

## 2. Logic Chain
1. **flex-shrink-0**: In Tailwind CSS v4, `flex-shrink` is renamed to `shrink`. Although `flex-shrink-0` is still supported for backward compatibility, it should be updated to `shrink-0` to comply with v4 standards.
2. **outline-none**: In v4, `outline-none` has been changed to strictly apply `outline-style: none`. The v3 behavior (which applies `outline: 2px solid transparent` to preserve high contrast accessibility) has been moved to a new utility called `outline-hidden`. We should migrate `outline-none` to `outline-hidden` to maintain the intended accessible behavior.
3. **h-screen / min-h-screen**: Tailwind v4 brings first-class support for dynamic viewport units (`dvh`, `dvw`). For mobile-first React applications, it is highly recommended to migrate `h-screen` to `h-dvh` and `min-h-screen` to `min-h-dvh` to prevent mobile browser UI overlap issues.
4. **transform**: In v3, the `transform` class was required to initialize CSS transforms before applying utilities like `translate-x-*` or `scale-*`. In v4, custom transform utilities directly manipulate the transform property natively, making the standalone `transform` class redundant. It should be safely removed to clean up class lists.

## 3. Caveats
- I did not review `.css` files (like `src/index.css`) as the prompt explicitly requested scanning `.tsx` files. There are multiple `@apply` usages in `index.css` that might contain these legacy utilities, but they are out of the specified scope.
- It is assumed that third-party UI components (if any) are either unstyled or do not strictly depend on the literal `outline-none` class name via regex selectors.

## 4. Conclusion
To fully transition `.tsx` components to Tailwind v4 syntax, the following global replacements should be implemented across `src/**/*.tsx`:
- Replace all instances of `flex-shrink-0` with `shrink-0`.
- Replace all instances of `outline-none` with `outline-hidden`.
- Replace all instances of `min-h-screen` with `min-h-dvh`.
- Replace all instances of `h-screen` with `h-dvh`.
- Replace all instances of `w-screen` with `w-dvw`.
- Remove standalone `transform` utility classes where they are paired with other transform utilities (e.g., `translate-*`, `scale-*`, `rotate-*`).

## 5. Verification Method
1. **Verification Command**: After applying the changes, run `npm run lint` and `npm run type-check` to ensure no syntax errors were introduced.
2. **File Inspection**: Use `grep_search` for the replaced terms (`flex-shrink-0`, `outline-none`, `min-h-screen`, `transform`) in the `src/` directory to confirm they return 0 results.
3. **Visual Regression / Testing**: Start the dev server (`npm run dev`) and spot-check affected pages (like `AdminLayout` and `FAQPage`) to ensure layout, focus states (outline), and mobile viewport height behave exactly as they did before the migration.
