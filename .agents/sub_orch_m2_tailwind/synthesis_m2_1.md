# Synthesis: CSS Migration for Tailwind v4

## Consensus Findings
All three Explorers confirmed that `src/index.css` is the only CSS file requiring updates.

## Resolved Conflicts / Actions Required
Based on the combined analysis, the following changes must be implemented in `src/index.css` to fully adopt Tailwind v4 recommended syntax:

1. **Class-based Dark Mode**: 
   Tailwind v4 defaults to media queries for dark mode. To preserve the existing class-based dark mode functionality (which toggles `.dark` on the `<html>` element), add the explicit dark mode variant at the top of the file:
   `@custom-variant dark (&:is(.dark *));` (or `@variant dark (&:where(.dark, .dark *));` depending on exact v4 specification).

2. **Migrate Utilities**:
   Replace the legacy `@layer utilities` block with individual `@utility` directives.
   - `@utility text-gradient { ... }`
   - `@utility safe-bottom { ... }`
   - `@utility safe-top { ... }`

3. **Migrate Animations**:
   Move the global `.animate-slide-in` class and `@keyframes slideIn` definition into the `@theme` block as CSS variables:
   `--animate-slide-in: ...`
   `@keyframes slideIn { ... }`

4. **Layer Global Custom CSS**:
   Wrap any remaining unlayered custom component CSS (e.g., `.driving-card`, `.reservation-cta-btn`, `.client-chip`) into `@layer components { ... }` to ensure they have the correct specificity relative to Tailwind's utility classes.

## Caveats
Ensure visual consistency and dark mode toggling remain 100% intact after the migration. No `.tsx` files should be modified in this step.
