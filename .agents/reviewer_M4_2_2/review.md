## Review Summary

**Verdict**: REQUEST_CHANGES

## Findings

### [Critical] Finding 1: Shared Suspense Boundary Blocks Critical Path
- **What**: `InstallPrompt` and `IOSInstallPrompt` are placed inside the exact same `<Suspense>` boundary as the main routing logic (`<Routes>`) in `src/lightEntry.tsx`.
- **Where**: `src/lightEntry.tsx` (lines 51-64)
- **Why**: React's `<Suspense>` waits for **ALL** lazy components within its boundary to resolve before rendering any of them. `InstallPrompt` imports `../../lib/firebase.ts`, which recursively pulls in the heavy Firebase suite (`firestore`, `functions`, `storage`, etc.). Because they share the Suspense boundary with `<Routes>`, the unauthenticated landing page will NOT render—and will instead show a spinner—until the entire Firebase SDK finishes downloading. This completely defeats the purpose of the lightweight entry point.
- **Suggestion**: Wrap `InstallPrompt` and `IOSInstallPrompt` in their own independent `<Suspense fallback={null}>` boundaries so their chunks do not block the critical rendering path of the main pages.

### [Major] Finding 2: Eager fetching of heavy Firebase dependencies by InstallPrompt
- **What**: Rendering `<InstallPrompt />` unconditionally upon page load triggers the dynamic import of its chunk, which then triggers the static import of `../../lib/firebase.ts`.
- **Where**: `src/components/common/InstallPrompt.tsx`
- **Why**: Even if wrapped in a separate Suspense boundary, fetching the heavy Firebase chunks concurrently during the initial page load will saturate network bandwidth, slowing down the retrieval of other critical assets (like images or fonts) for the landing page.
- **Suggestion**: Decouple `InstallPrompt`'s analytics logging from the heavy `firebase.ts` (e.g., by creating a lightweight analytics wrapper), OR delay the rendering of `InstallPrompt` (e.g., using a `setTimeout` before rendering it) so it doesn't compete for network resources during the initial First Contentful Paint.

## Verified Claims
- `manualChunks` in `vite.config.js` correctly isolate Firebase and vendor chunks → verified via `view_file` → PASS
- Authentication pages (`LandingPage`, `LoginPage`, etc.) use `lazyWithRetry` → verified via `view_file` → PASS

## Challenge Summary

**Overall risk assessment**: CRITICAL

## Challenges

### [Critical] Challenge 1: "Code splitting" without Suspense isolation
- **Assumption challenged**: Using `lazy()` and dynamic imports automatically optimizes load times and prevents blocking.
- **Attack scenario**: On a slower network (e.g., 3G), a user visits the landing page. The browser requests the `LandingPage` chunk (small) and the `InstallPrompt` chunk (small, but it requires the massive `firebase-db` and `firebase-ext` chunks). Even if `LandingPage` downloads in 100ms, the Suspense boundary forces React to wait 3000ms for the Firebase chunks to finish before it drops the fallback spinner. The user stares at a blank screen for 3 seconds.
- **Blast radius**: The core goal of Milestone 4.2—a fast, unauthenticated entry point—is entirely neutralized.
- **Mitigation**: Implement strict boundary isolation: `<Suspense fallback={null}><InstallPrompt /></Suspense>`.
