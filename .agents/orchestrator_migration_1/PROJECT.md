# Project: TailwindCSS v4 Migration & Code Optimization

## Architecture
- Phase 1: TailwindCSS v4 Migration
- Phase 2: React & Build Optimization

## Milestones
| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| 1 | Rule Updates & Tailwind Setup | Neutralize D17, update package.json, Vite/PostCSS config | none | DONE |
| 2 | Tailwind Refactoring | Migrate all `.tsx` and `.css` to v4 syntax | M1 | DONE |
| 3 | Static Analysis Fixes | Fix all ESLint & TSC warnings/errors | M2 | DONE |
| 4 | React & Build Optimization | Code splitting, `React.memo`, component extraction | M3 | DONE |

## Interface Contracts
N/A - This is a project-wide refactoring task.

## Code Layout
- `.agent/agents.md`, `.agent/rules/coding-conventions.md`
- `package.json`, `vite.config.ts`, `postcss.config.js`
- `src/**/*.tsx`, `src/**/*.css`
