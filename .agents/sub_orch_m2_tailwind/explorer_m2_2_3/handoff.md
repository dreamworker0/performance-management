# Tailwind v4 Component Refactoring Analysis

## Observation
I scanned `src/**/*.tsx` for legacy Tailwind v3 syntax that needs updating for Tailwind v4.

**1. Invalid `calc()` syntax in arbitrary values**
Tailwind v4 parses arbitrary values exactly as standard CSS. Standard CSS requires spaces around `-` and `+` operators inside `calc()`. We have 8 instances of `max-h-[calc(100vh-180px)]` which will generate invalid CSS `max-h: calc(100vh-180px)` in v4.
Files affected:
- `src/components/admin/ClientDetailPanel.tsx`:99
- `src/components/admin/EmployeeManager.tsx`:401
- `src/components/admin/EnrollmentPanels.tsx`:82, 185, 339
- `src/components/admin/PartnerManager.tsx`:298
- `src/components/admin/RecordCreatePanel.tsx`:174
- `src/components/admin/RecordDetailPanel.tsx`:60

**2. Deprecated `flex-shrink` classes**
Tailwind v4 removes the `flex-shrink` and `flex-grow` utilities in favor of `shrink` and `grow`. There are 65 instances of `flex-shrink-0` across various `.tsx` files.
Examples:
- `src/components/admin/CategoryTreeManager.tsx`:271
- `src/components/admin/ClientListView.tsx`:51
- `src/components/admin/EmployeeListItem.tsx`:76
- And 62 more instances.

**3. Deprecated Opacity Utilities**
I checked for deprecated utilities like `text-opacity-*`, `bg-opacity-*`, `border-opacity-*`, `divide-opacity-*`, `ring-opacity-*`. None were found. Colors already use the modern `bg-black/40` or `text-primary-900/40` format which works perfectly in v4.

**4. Arbitrary Variants**
Classes using arbitrary variants like `[&::-webkit-scrollbar]:hidden` and `[scrollbar-width:none]` were found and reviewed. These are still fully supported and correctly parsed in Tailwind v4.

## Logic Chain
1. **`calc()` syntax**: In v3, `calc(100vh-180px)` was either tolerated or automatically patched by the underlying parser. Since v4 strictly maps the arbitrary value `-[...]` content to standard CSS, this must be updated to `max-h-[calc(100vh_-_180px)]` (using `_` to represent the space required by CSS).
2. **`flex-shrink`**: The official Tailwind v4 migration guide states `flex-shrink` utilities are removed and replaced by `shrink`. Therefore, `flex-shrink-0` must be replaced with `shrink-0`.
3. **Other v3 to v4 breaks**: Missing space inside arbitrary values and removed classes are the two primary breaks for this codebase's React components.

## Caveats
- This investigation was scoped only to `.tsx` components within `src/`. No `.css` files or `tailwind.config.js` files were analyzed.
- The `outline-none` class was found in multiple files. In v4, it changes behavior to `outline-style: none` (without altering `outline-color`). This is technically not a syntax error, so it wasn't flagged for replacement, but it might require visual testing.

## Conclusion
To migrate the React components to Tailwind v4 syntax, the following updates must be made:
1. Replace all occurrences of `max-h-[calc(100vh-180px)]` with `max-h-[calc(100vh_-_180px)]` (8 occurrences in 6 files).
2. Replace all occurrences of `flex-shrink-0` with `shrink-0` (65 occurrences).

## Verification Method
1. Run `grep -r "max-h-\[calc(100vh-180px)\]" src/` to ensure 0 matches.
2. Run `grep -r "flex-shrink-0" src/` to ensure 0 matches.
3. Start the dev server and visually inspect the detail panels and lists to ensure layout (max height and flex shrinking) remains intact.
