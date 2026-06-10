# Synthesis: Component Refactoring for Tailwind v4

## Consensus Findings
The Explorers scanned `src/**/*.tsx` for legacy Tailwind v3 syntax. While one explorer reported the codebase was mostly modern, a combined analysis of the other two explorers identified specific breaking or deprecated patterns that must be updated for strict Tailwind v4 compliance.

## Resolved Conflicts / Actions Required
The following refactoring operations must be applied to all `.tsx` files in `src/`:

1. **`flex-shrink` deprecation**:
   - Replace all instances of `flex-shrink-0` with `shrink-0`.
   - Replace all instances of `flex-shrink` with `shrink`.

2. **Calc Function Spacing**:
   - Tailwind v4 has stricter CSS parsing. Ensure that all arbitrary `calc()` values have spaces around operators.
   - Replace patterns like `max-h-[calc(100vh-180px)]` with `max-h-[calc(100vh_-_180px)]`. Scan for other missing spaces in calc operations.

3. **`outline-none` Behavior Change**:
   - In Tailwind v4, `outline-none` strictly removes the outline, which harms accessibility. To preserve v3 behavior, replace `outline-none` with `outline-hidden` where used on focusable elements (like inputs and buttons).

4. **Viewport Units (Optional but recommended)**:
   - Modernize `*-screen` (like `h-screen`, `w-screen`, `min-h-screen`) to use dynamic viewport units `*-dvh` or `*-dvw` (like `h-dvh`, `w-dvw`) to fix mobile browser UI bar issues.

5. **Redundant `transform`**:
   - The `transform` class is no longer necessary to enable transforms in modern Tailwind. Remove it where it appears redundantly alongside other transform utilities (like `translate-x-2`, `scale-95`).

## Caveats
When doing mass search-and-replace, ensure that only exact class matches are replaced (e.g., matching word boundaries or within class strings) so as not to accidentally break arbitrary URLs or unrelated text.

## Verification
- Run `npm run lint` and `npm run build` after modifications to ensure there are no syntax errors.
