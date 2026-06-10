# Observation
- Target directory: `src/**/*.css`
- Search results: Only one file exists: `src/index.css`.
- The `package.json` file confirms Tailwind CSS is already at v4 (`"tailwindcss": "^4.3.0"`, `"@tailwindcss/vite": "^4.3.0"`).
- `src/index.css` is already mostly migrated to Tailwind v4 syntax:
  - It uses `@import "tailwindcss";` instead of the old `@tailwind` directives.
  - It uses the `@theme` block properly with CSS variables (e.g., `--color-primary-50`, `--animate-fade-in`, `@keyframes fadeIn`).
- However, there is one remaining Tailwind v3 pattern in `src/index.css` (lines 286-298):
  ```css
  @layer utilities {
    .text-gradient { ... }
    .safe-bottom { ... }
    .safe-top { ... }
  }
  ```
  Tailwind v4 recommends using the `@utility` directive to register custom utilities instead of wrapping them in `@layer utilities`.

# Logic Chain
1. The objective is to identify changes required to update CSS to the new v4 *recommended* syntax.
2. We scanned the `src/` directory and found only `index.css`.
3. Analyzing `index.css`, we see that the `@theme` configuration, imports, and variables are already compliant with v4.
4. In Tailwind v4, custom utility classes should be declared using the `@utility` directive. The existing `@layer utilities { .class { ... } }` pattern is a v3 legacy pattern.
5. Updating this block to use `@utility` will fully align `index.css` with Tailwind v4's recommended structure.

# Caveats
- `@layer components` and `@apply` are still used heavily in `index.css`. While Tailwind v4 supports them, the modern approach leans toward avoiding excessive `@apply` in favor of standard CSS or direct utility classes. However, since they are still completely valid and functional in v4, no strict rewrite is required unless specifically desired by the implementer.

# Conclusion
Only `src/index.css` needs modification. The following change is required to adopt the recommended Tailwind v4 syntax:
- Replace the `@layer utilities` block with the `@utility` directive for each custom utility class.

**Before:**
```css
@layer utilities {
  .text-gradient { ... }
  .safe-bottom { ... }
  .safe-top { ... }
}
```

**After:**
```css
@utility text-gradient {
  @apply bg-clip-text text-transparent bg-gradient-to-r from-primary-600 to-primary-400;
}

@utility safe-bottom {
  padding-bottom: env(safe-area-inset-bottom, 0px);
}

@utility safe-top {
  padding-top: env(safe-area-inset-top, 0px);
}
```

# Verification Method
1. After the changes are made, run the frontend build: `npm run build`
2. Verify that there are no CSS syntax errors or Vite build failures.
3. Start the dev server `npm run dev:frontend` and inspect the browser to ensure the `text-gradient`, `safe-bottom`, and `safe-top` utility classes are still applied correctly in the DOM.
