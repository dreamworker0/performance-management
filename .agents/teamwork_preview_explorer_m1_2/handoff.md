# Handoff Report: TailwindCSS v4 Migration & Rule Neutralization

## 1. Observation
- **`.agent/agents.md`**: Line 32 contains the rule `D17` which strictly prohibits Tailwind v4 syntax (`| D17 | TailwindCSS v4 문법 사용 | v3 문법만...`).
- **`.agent/rules/coding-conventions.md`**: Line 264 specifies `- **TailwindCSS v3**: @apply, @layer 사용 가능, v4 문법 사용 금지`.
- **`package.json`**: Lists `tailwindcss` (^3.4.19), `autoprefixer` (^10.4.24), and `postcss` (^8.5.6) as devDependencies.
- **`tailwind.config.js`**: Contains v3 configuration including custom colors (`primary`, `accent`, `surface`), font sizes, fonts, shadows, and animations.
- **`postcss.config.js`**: Exists to load `tailwindcss` and `autoprefixer` plugins.
- **`vite.config.js`**: Standard Vite config, does not currently use the Tailwind Vite plugin.
- **`src/index.css`**: Starts with standard v3 directives (`@tailwind base; @tailwind components; @tailwind utilities;`).

## 2. Logic Chain
- **Neutralize D17**: The project is migrating to v4, so the documentation rules prohibiting it must be removed or updated to endorse v4.
- **Package Update**: v4 utilizes a different architecture, especially for Vite. PostCSS and Autoprefixer are no longer necessary as standard Tailwind v4 uses Lightning CSS under the hood. Thus, we should remove the old packages and introduce `@tailwindcss/vite` and `tailwindcss` at version `^4.3.0`.
- **Config Migration**: v4 eliminates `tailwind.config.js` in favor of CSS variables within the `@theme` directive in the main CSS file. The custom theme variables (colors, fonts, animations) must be ported from `tailwind.config.js` to `src/index.css`.
- **Vite Integration**: `vite.config.js` must be updated to use the `@tailwindcss/vite` plugin.
- **Cleanup**: `tailwind.config.js` and `postcss.config.js` should be deleted.

## 3. Caveats
- No deep check was done on specific CSS file rules (`@apply` usage) since Tailwind v4 still supports `@apply`. Breaking changes in class names between v3 and v4 might need manual resolution during implementation, but basic theming will port cleanly.

## 4. Conclusion
The implementation strategy for the worker agent should be:
1. **Rule Edit**: Remove or rewrite the `D17` row in `.agent/agents.md` and update `coding-conventions.md` Section 7 to explicitly allow v4.
2. **NPM Dependencies**: Modify `package.json` to remove `postcss`, `autoprefixer`, and update `tailwindcss` while adding `@tailwindcss/vite` (target v4.3.0).
3. **Delete Configs**: Delete `tailwind.config.js` and `postcss.config.js`.
4. **Update `vite.config.js`**: Import `@tailwindcss/vite` and add `tailwindcss()` to the `plugins` array.
5. **Update `src/index.css`**: Replace the top `@tailwind` imports with `@import "tailwindcss";`. Convert the old `tailwind.config.js` theme block into a v4 `@theme` block containing CSS variables (e.g., `--color-primary-50: #eff6ff;`, `--font-sans: ...`).

## 5. Verification Method
- **Run build & dev server**: Execute `npm run build` and `npm run dev:frontend` to verify that the Tailwind v4 Vite plugin compiles without errors.
- **Visual Check**: Open the application locally or run Playwright tests (`npm run test:e2e`) to ensure styles (like primary colors and animations) are applied correctly.
- **Lint Check**: Run `npm run lint` to ensure no lingering v3 ESLint errors surface due to rule modifications.
