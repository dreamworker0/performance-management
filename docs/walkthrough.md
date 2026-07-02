# Project Walkthrough: Performance Management Program

This document serves as a comprehensive summary of the project's evolution, detailing the initial feature development and the subsequent performance and build optimizations. It is divided into two primary phases.

## Phase 1: Core Feature Completion

During the initial phase, the fundamental architecture and core business features of the social welfare performance management application were established. 

### 1. Project Foundation & Architecture
- **Tech Stack Setup**: The project was bootstrapped using Vite, React (TypeScript), and TailwindCSS to provide a fast and modern frontend framework.
- **Backend Services**: Firebase was integrated for Authentication, Cloud Firestore (legacy domain), Storage, and Hosting. A hybrid approach was designed using Cloud Run (Express + Prisma + PostgreSQL) for new, transaction-heavy domains.

### 2. Authentication & Authorization
- **Google Login**: Implemented seamless authentication using Firebase Auth (`LoginPage.tsx`).
- **Role-Based Access Control (RBAC)**: Developed a robust routing system catering to different user tiers:
  - `superAdmin`: Platform-wide oversight and organization approval.
  - `admin`: Organization-level management (employees, business plans, performance).
  - `employee` & `instructor`: Data entry and localized views.

### 3. Core Business Logic
- **Organization Onboarding**: Built an application and approval workflow, complemented by AI (Gemini OCR) for automated document verification.
- **Employee & Client Management**: Created CRUD interfaces for organization admins to manage staff, clients, and issue secure invitation codes.
- **Performance Tracking**: Implemented the core 5-type performance logging system with hierarchical category management.
- **Notifications & UI**: Added an in-app notification bell and responsive dark mode support.

---

## Phase 2: React & Build Optimization

As the application grew, the frontend experienced performance bottlenecks and bloated bundle sizes. Phase 2 focused purely on rendering efficiency and bundle optimization to ensure a lightweight and responsive user experience.

### 1. React Rendering Optimizations
To combat unnecessary re-renders across the application (especially in complex admin and super-admin dashboards), aggressive memoization strategies were applied:
- **`React.memo`**: Stateless presentational components, particularly SVG icons (`src/components/icons/index.tsx`) and list items (`EmployeeListItem.tsx`, `FeedbackItem.tsx`, `OrgCard.tsx`), were wrapped in `React.memo`. This ensures they only re-render when their explicit props change.
- **`useCallback`**: Custom hooks (e.g., `useEmployeeManager.ts`, `useCategoryTree.ts`, `useSettings.ts`) were refactored to wrap exported event handlers and mutator functions with `useCallback`. This stabilized function references passed down to memoized child components.
- **`useMemo`**: Heavy derivations of data, such as filtered lists, aggregated statistics, and complex configuration arrays, were wrapped in `useMemo`. This prevents expensive recalculations on every render cycle. Constant arrays were extracted or stabilized (e.g., using an `EMPTY_ARRAY` constant).

### 2. Code Splitting & Lazy Loading
To achieve a fast initial Time To Interactive (TTI), the monolithic bundle was broken down:
- **Route-Level Splitting**: Using `React.lazy` (specifically a `lazyWithRetry` wrapper) and `<Suspense>`, non-critical routes were deferred. Authentication routes like `LandingPage`, `LoginPage`, and `OrgApplicationPage` are now loaded asynchronously.
- **Granular Component Lazy Loading**: Unauthenticated entry points (`src/lightEntry.tsx`) were stripped of heavy static imports. Secondary UI components like `InstallPrompt` and `IOSInstallPrompt` are now dynamically imported, preventing them from dragging Firebase initialization code into the critical rendering path.

### 3. Vite Bundle Chunking Strategies
Vite's Rollup configuration (`vite.config.js`) was tuned to improve caching and reduce the main chunk size:
- **Manual Chunks (`manualChunks`)**: Heavy third-party dependencies were isolated. 
  - `firebase-ext`: Firebase Functions and App Check modules were grouped into their own chunk.
  - `firebase-analytics`: Analytics modules were split off so they don't block the UI rendering thread.
- **Sentry & UI Libraries**: Libraries like Sentry and Recharts were configured to be chunked separately, significantly reducing the initial JavaScript payload size and ensuring that updates to application logic do not invalidate cached vendor libraries.

### Summary
By transitioning from Phase 1's feature-heavy development to Phase 2's rigorous optimization, the application transformed into a highly performant PWA. The combination of React memoization and strategic Vite code-splitting ensures that both unauthenticated visitors and authenticated administrators experience minimal load times and fluid interactions.
