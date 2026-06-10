# 1. Observation
- `SCOPE_M1.md` mandates neutralizing rule D17, updating `package.json` to TailwindCSS v4.3, and migrating `tailwind.config.js` to v4 architecture in `index.css` using `@theme`.
- `.agent/agents.md` at line 32 contains the rule: `| D17 | TailwindCSS v4 문법 사용 | v3 문법만 (@apply, @layer) | [coding-conventions §7](rules/coding-conventions.md) |`.
- `.agent/rules/coding-conventions.md` at line 264 states: `- **TailwindCSS v3**: \`@apply\`, \`@layer\` 사용 가능, v4 문법 사용 금지`.
- `package.json` specifies `"tailwindcss": "^3.4.19"`, `"autoprefixer": "^10.4.24"`, `"postcss": "^8.5.6"`.
- `vite.config.js` imports react and PWA plugins but does not use `@tailwindcss/vite`.
- `tailwind.config.js` exists with an `extend` object for `fontSize`, `colors`, `fontFamily`, `boxShadow`, `backdropBlur`, `animation`, and `keyframes`.
- `src/index.css` uses Tailwind v3 directives: `@tailwind base;`, `@tailwind components;`, `@tailwind utilities;`.

# 2. Logic Chain
- To fulfill the scope, rule D17 must be removed or marked as deprecated/neutralized from both `agents.md` and `coding-conventions.md` to allow the AI to use v4 syntax without triggering the rules.
- To update `package.json`, we need to change `tailwindcss` to `^4.3.0` and add `@tailwindcss/vite` as a dev dependency. `postcss` and `autoprefixer` can likely be removed if they are solely for Tailwind.
- `vite.config.js` must be updated to import and use `@tailwindcss/vite`.
- Tailwind v4 uses a CSS-only configuration via the `@theme` block. `tailwind.config.js` should be deleted, and its contents (colors, fonts, box-shadows, animations, keyframes, etc.) should be translated to CSS variables under `@theme` in `src/index.css`.
- `src/index.css` directives must be updated from `@tailwind *` to `@import "tailwindcss";` and `@theme { ... }`. Custom keyframes will also need to be defined outside `@theme`.

# 3. Caveats
- Keyframe animations defined in `tailwind.config.js` need careful translation because `@theme` does not natively parse nested JS objects for keyframes in the same way. The worker needs to define standard `@keyframes` blocks in the CSS and then link them via `--animate-*` variables in `@theme`.
- If `postcss` is used by other tools, removing it might break them. However, standard Tailwind Vite setups in v4 recommend `@tailwindcss/vite` instead of PostCSS.

# 4. Conclusion
1. **Neutralize Rules**:
   - In `.agent/agents.md`, remove row `| D17 | ...` or explicitly change it to allow v4.
   - In `.agent/rules/coding-conventions.md` (line 264), update to permit TailwindCSS v4 syntax.
2. **Update Dependencies**:
   - Update `package.json`: install `tailwindcss@^4.3.0`, `@tailwindcss/vite@^4.3.0`, remove `postcss` and `autoprefixer` if unneeded.
3. **Migrate Configuration**:
   - Delete `tailwind.config.js` (and optionally `postcss.config.js` if it exists and is unneeded).
   - Update `vite.config.js` to include `import tailwindcss from '@tailwindcss/vite'` and `tailwindcss()` in the `plugins` array.
   - In `src/index.css`, replace `@tailwind` directives with `@import "tailwindcss";`. Convert `tailwind.config.js` theme values into `@theme` block CSS variables (e.g., `--color-primary-50`, `--font-sans`, `--animate-fade-in`), and manually append standard CSS `@keyframes` definitions.

# 5. Verification Method
- Check rule modifications in `.agent/agents.md` and `.agent/rules/coding-conventions.md`.
- Run `npm install` after updating `package.json`.
- Run the build process (`npm run build`) and check if Vite builds successfully with TailwindCSS v4 plugins.
- Review `src/index.css` to confirm `@theme` is correctly populated and `tailwind.config.js` is removed.
- Run `npm run lint` and `npm test` to ensure rule modifications did not break formatting or related configurations.
