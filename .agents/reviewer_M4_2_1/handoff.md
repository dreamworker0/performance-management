# Handoff Report: Review of M4.2

## 1. Observation
- `vite.config.js` correctly defines `manualChunks` for `firebase-ext`, `firebase-analytics`, etc.
- `src/lightEntry.tsx` correctly uses `lazyWithRetry` for the authentication pages.
- `src/lightEntry.tsx` was modified by the worker to also dynamically import `InstallPrompt` and `IOSInstallPrompt`.
- However, `InstallPrompt` and `IOSInstallPrompt` are placed inside the exact same `<Suspense>` boundary as the `<Routes>` in `src/lightEntry.tsx`.
- `src/components/common/InstallPrompt.tsx` contains a static import: `import { getAnalyticsInstance } from '../../lib/firebase';`.
- `src/lib/firebase.ts` statically imports `firestore`, `functions`, `storage`, and `app-check`.

## 2. Logic Chain
1. By placing the newly lazy-loaded prompts inside the same `<Suspense>` boundary as `<Routes>`, React will suspend the entire boundary until the prompts and their dependencies are fully downloaded.
2. Because `InstallPrompt.tsx` statically imports `lib/firebase.ts`, downloading `InstallPrompt` triggers the network download of the heavy `firebase-db` and `firebase-ext` chunks.
3. Therefore, the initial paint of `LandingPage` is blocked by the downloading of heavy Firebase modules, completely defeating the purpose of the lightweight entry point.
4. To fix this, `InstallPrompt` must dynamically import `getAnalyticsInstance` inside `logPwaEvent` rather than at the top level, and the `<Suspense>` boundaries in `lightEntry.tsx` must be separated.

## 3. Caveats
- No caveats. The logic flaw is clear and verified statically.

## 4. Conclusion
- The worker's implementation introduces an integrity violation (Logic Flaw / Performance Bug) where the Code Splitting strategy fails its primary objective due to a shared Suspense boundary and a hidden static dependency on `lib/firebase.ts`.
- Verdict: REQUEST_CHANGES.

## 5. Verification Method
- Verify that `InstallPrompt.tsx` no longer statically imports `lib/firebase`.
- Verify that `lightEntry.tsx` places the prompts in a separate `<Suspense fallback={null}>` boundary.
