# Handoff: Milestone 1 - TailwindCSS v4 Migration

## 1. Observation
- `d:\apps\실적관리프로그램\.agent\agents.md`: Line 32 contains `| D17 | TailwindCSS v4 문법 사용 | v3 문법만 (@apply, @layer) | [coding-conventions §7](rules/coding-conventions.md) |`.
- `d:\apps\실적관리프로그램\.agent\rules\coding-conventions.md`: Line 264 contains `- **TailwindCSS v3**: \`@apply\`, \`@layer\` 사용 가능, v4 문법 사용 금지`.
- `d:\apps\실적관리프로그램\package.json`: Lines 57, 69, 71 specify `autoprefixer` (`^10.4.24`), `postcss` (`^8.5.6`), and `tailwindcss` (`^3.4.19`).
- `d:\apps\실적관리프로그램\postcss.config.js`: Currently configures `tailwindcss` and `autoprefixer`.
- `d:\apps\실적관리프로그램\vite.config.js`: Uses Vite, but does not use the `@tailwindcss/vite` plugin.
- `d:\apps\실적관리프로그램\tailwind.config.js`: Contains custom theme properties like `colors` (primary, accent, surface), `fontSize` (xs, sm), `fontFamily`, `boxShadow`, `backdropBlur`, `animation`, and `keyframes`.
- `d:\apps\실적관리프로그램\src\index.css`: Uses old `@tailwind base;`, `@tailwind components;`, `@tailwind utilities;` directives.

## 2. Logic Chain
1. **Neutralizing D17**: To align with the migration, the D17 rule in `agents.md` must be removed, and `coding-conventions.md` must be updated to endorse TailwindCSS v4.
2. **Package Update**: TailwindCSS v4 integrated with Vite drops the necessity of `postcss` and `autoprefixer` plugins. Therefore, these should be removed, and `tailwindcss` and `@tailwindcss/vite` should be updated/added with version `^4.3.0` (as per task requirements).
3. **Config Migration**: 
   - `postcss.config.js` and `tailwind.config.js` are no longer needed.
   - `vite.config.js` needs to incorporate the `@tailwindcss/vite` plugin.
   - The theme configuration must be migrated into `src/index.css` using the new `@theme` directive and CSS variables (e.g., `--color-primary-50`, `--font-sans`, `--animate-fade-in`). `@import "tailwindcss";` must replace the old `@tailwind` directives.

## 3. Caveats
- No caveats regarding the migration path itself, but the exact version `^4.3.0` might not natively exist yet in npm depending on the current registry state. However, the exact version `^4.3.0` should be used as requested.
- `@layer components` and `@layer utilities` in `src/index.css` should generally continue working with v4, but we assume the worker will verify this during the build step.

## 4. Conclusion
The worker should implement the following strategy:
1. **Remove D17**: Delete the D17 row in `.agent/agents.md`.
2. **Update Conventions**: Update `.agent/rules/coding-conventions.md` (Line 264) to say `- **TailwindCSS v4**: v4 문법 및 \`@theme\` 지시어 사용`.
3. **Update Dependencies (`package.json`)**:
   - Add `"@tailwindcss/vite": "^4.3.0"`.
   - Update `"tailwindcss"` to `"^4.3.0"`.
   - Remove `"autoprefixer"` and `"postcss"`.
4. **Delete Configs**: Delete `postcss.config.js` and `tailwind.config.js`.
5. **Update Vite Config**: In `vite.config.js`, `import tailwindcss from '@tailwindcss/vite'` and add `tailwindcss()` to the plugins array.
6. **Migrate CSS (`src/index.css`)**: 
   - Replace `@tailwind` directives with `@import "tailwindcss";`.
   - Add an `@theme` block converting the old `tailwind.config.js` properties to CSS variables (e.g. `--color-primary-50: #eff6ff;`, `--text-xs: 0.8125rem; --text-xs--line-height: 1.125rem;`, etc.).
   - Move keyframes directly into the `@theme` block.

## 5. Verification Method
1. Run `npm install` to install the updated dependencies.
2. Run `npx tsc --noEmit` and `npm run lint` to ensure no typing or formatting issues were introduced.
3. Run `npm run dev:frontend` and confirm the Vite server starts without Tailwind configuration errors.
4. Run `npm run build` to verify the CSS compiles correctly using the new `@tailwindcss/vite` compiler.
