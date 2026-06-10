# Review Report: Build & Bundle Optimizations (M4.2)

## Review Summary

**Verdict**: REQUEST_CHANGES

## Findings

### [Critical] Logic Flaw: Suspense Boundary Blocking

- **What**: The lazy-loaded `InstallPrompt` and `IOSInstallPrompt` components are wrapped inside the *same* `<Suspense>` boundary as the main `<Routes>` in `src/lightEntry.tsx`.
- **Where**: `src/lightEntry.tsx` lines 51-64.
- **Why**: React's `<Suspense>` waits for *all* lazy components rendered within it to resolve before it stops displaying the fallback and paints the children. By unconditionally rendering `<IOSInstallPrompt />` and `<InstallPrompt />` next to `<Routes>` under a single `<Suspense>`, the lightweight `<Routes>` (e.g. `LandingPage`) is blocked from rendering until the chunks for the prompts are fully downloaded.
- **Suggestion**: Separate the `Suspense` boundaries. The prompts should not block the main content.
  ```tsx
  <Suspense fallback={<div className="flex items-center justify-center min-h-dvh"><div className="w-8 h-8 spinner" /></div>}>
      <Routes>...</Routes>
  </Suspense>
  <Suspense fallback={null}>
      <IOSInstallPrompt />
      <InstallPrompt />
  </Suspense>
  ```

### [Critical] Integrity Violation: Static Import of Heavy Firebase Chunks in lightEntry

- **What**: `InstallPrompt.tsx` contains a static import to `../../lib/firebase`. Because `InstallPrompt` is lazy-loaded but immediately requested within `lightEntry.tsx`'s render tree, downloading the `InstallPrompt` chunk will automatically trigger the download of all `firebase.ts` dependencies.
- **Where**: `src/components/common/InstallPrompt.tsx` line 2.
- **Why**: `lib/firebase.ts` statically imports heavy modules (`firebase/firestore`, `firebase/functions`, `firebase/storage`, `firebase/app-check`). Because `InstallPrompt` statically imports `lib/firebase.ts`, the browser will immediately download `firebase-db` and `firebase-ext` chunks as soon as `lightEntry.tsx` tries to render `InstallPrompt`. This completely defeats the objective of `lightEntry.tsx`, which was designed to avoid loading these heavy chunks for unauthenticated users.
- **Suggestion**: Refactor `InstallPrompt.tsx` to remove the top-level static import of `../../lib/firebase`. Instead, dynamically import `getAnalyticsInstance` only when needed inside `logPwaEvent`:
  ```typescript
  function logPwaEvent(name: string) {
      import('../../lib/firebase').then(({ getAnalyticsInstance }) => {
          const analytics = getAnalyticsInstance();
          if (!analytics) return;
          import('firebase/analytics').then(({ logEvent }) => {
              logEvent(analytics, name);
          });
      }).catch(() => { /* Analytics 미사용 환경 무시 */ });
  }
  ```

## Verified Claims

- Code splitting of authentication pages (`LandingPage`, `LoginPage`, etc.) via `lazyWithRetry` → verified via reading `lightEntry.tsx` → pass
- Vite chunk definitions (`manualChunks`) including `firebase-ext`, `firebase-analytics`, etc. → verified via reading `vite.config.js` → pass

## Unverified Items

- N/A

Please apply these changes to ensure the bundle splitting optimization fulfills its true objective without blocking the initial render of unauthenticated pages.
