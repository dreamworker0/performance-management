# Observation
1. Only one CSS file exists in the scope: `src/index.css`.
2. The project uses class-based dark mode. In `src/App.tsx`, there are toggles for the `.dark` class on the `root` (`<html>`) element (`root.classList.add('dark');`).
3. `src/index.css` is already mostly using Tailwind v4 syntax (e.g., `@import "tailwindcss";` and `@theme { ... }`).
4. However, `src/index.css` lacks the explicit class-based dark mode variant definition required by Tailwind v4. Without it, `dark:` modifiers compile to `@media (prefers-color-scheme: dark)` instead of matching the `.dark` class.
5. `src/index.css` (lines 286-298) uses the deprecated `@layer utilities` directive to define custom utilities (`.text-gradient`, `.safe-bottom`, `.safe-top`).

# Logic Chain
1. **Dark Mode**: Because Tailwind v4 defaults to media query-based dark mode, we must explicitly declare a custom variant for class-based dark mode to ensure visual consistency and keep the user's manual dark mode toggle working. This is done by adding `@custom-variant dark (&:is(.dark *));` right after the Tailwind import.
2. **Utilities**: Tailwind v4 deprecated the `@layer utilities` directive. To properly register custom utilities (which allows them to be used with modifiers like `hover:` or `dark:`), they must be migrated to the new `@utility` directive.
   - `.text-gradient` -> `@utility text-gradient`
   - `.safe-bottom` -> `@utility safe-bottom`
   - `.safe-top` -> `@utility safe-top`
3. **Components**: The `@layer components` and `@layer base` wrappers in the file function correctly as standard CSS layers in v4, so no strictly necessary changes are required there.

# Caveats
No caveats. The required modifications are small and well-documented in Tailwind CSS v4 migration guides.

# Conclusion
To update `src/index.css` to the recommended Tailwind v4 syntax:
1. Add `@custom-variant dark (&:is(.dark *));` at the top of the file, just below `@import "tailwindcss";`.
2. Replace the `@layer utilities` block with individual `@utility` directives for `text-gradient`, `safe-bottom`, and `safe-top`.

# Verification Method
1. Make the recommended changes to `src/index.css`.
2. Run `npm run dev:frontend`.
3. Open the browser and toggle the dark mode switch in the admin layout to verify that dark mode styles apply correctly.
4. Verify that the `.text-gradient` utility works correctly (e.g., in UI headings).
