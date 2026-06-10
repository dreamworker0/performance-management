# Rendering Optimization Analysis (Milestone 4.1)

## Observation

1. **File Sizes**: Checked all `.tsx` files in `src/components/payment`, `src/components/superAdmin`, and `src/components/common`. The largest file is `OrgApplicationList.tsx` at ~360 lines. No components exceed the 800-line threshold.
2. **Missing `React.memo` in List Components**:
   - `src/components/superAdmin/FeedbackItem.tsx`: Rendered in lists (`timelineFeedbacks.map` and `group.items.map` in `FeedbackManagement.tsx`) but lacks `React.memo`.
   - `src/components/superAdmin/DeletedOrgCard.tsx`: Rendered in a list (`deletedOrgs.map` in `OrgManagement.tsx`) but lacks `React.memo`.
3. **Broken Memoization (Inline Handlers/Arrays)**:
   - `src/components/superAdmin/OrgManagement.tsx`: Passes inline array `members={membersMap[org.id] || []}` to the memoized `OrgCard`. `handleRestore` and `handlePermanentDelete` are not memoized and passed to `DeletedOrgCard`.
   - `src/components/superAdmin/OrgApplicationList.tsx`: Handlers passed to the memoized `OrgAppCard` (`handleApprove`, `handleReject`, `handleDelete`, `handleMoveToPending`, `handleAiReanalyze`, and an inline lambda for `onToggleImage`) are not memoized.
4. **Missing Component Extraction**:
   - `src/components/superAdmin/OrgBulkRegisterModal.tsx`: Renders a large list of `<tr>` elements directly via `rows.map`. Handlers `updateCell` and `handlePaste` lack `useCallback`. Typing in any single input updates the `rows` state and forces a re-render of the entire table.

## Logic Chain

1. **Size check**: Since no component approaches the 800-line limit, no component splitting is mandated by file size.
2. **Unnecessary Re-renders in Lists**: Components mapped over arrays (`FeedbackItem`, `DeletedOrgCard`) update completely whenever their parent states change unless wrapped in `React.memo`. Wrapping them prevents wasteful reconciliation.
3. **Prop Stability for Memoized Components**: `OrgCard` and `OrgAppCard` are already wrapped in `React.memo`. However, their parents (`OrgManagement`, `OrgApplicationList`) pass unstable references (e.g. `[]`, recreated async functions, and inline arrow functions). This causes `React.memo` to fail its shallow equality check and re-render anyway. Using stable defaults (`const EMPTY_ARRAY = []`) and `useCallback` restores the optimization.
4. **Form Table Optimization**: In `OrgBulkRegisterModal`, state is lifted to the modal level (`rows`). A keystroke creates a new `rows` array. Since rows are inline `<tr>` elements without `React.memo`, React re-renders every row. Extracting the `<tr>` into a memoized component and memoizing the update handlers ensures only the modified row re-renders.

## Caveats

- I did not verify if any children of `common` modals strictly need memoization, as modals are generally singletons or conditionally rendered without heavy list mapping. They were excluded from the critical findings to focus on high-impact list renders.
- `updateCell` and `handlePaste` in `OrgBulkRegisterModal` depend on `setRows`. Wrapping them in `useCallback` with a functional state update (`setRows(prev => ...)`) is necessary to avoid stale closures.

## Conclusion

To resolve unnecessary re-renders, the following changes should be implemented:

1. **`src/components/superAdmin/FeedbackItem.tsx`** & **`DeletedOrgCard.tsx`**: Wrap the default export with `React.memo`.
2. **`src/components/superAdmin/OrgManagement.tsx`**:
   - Extract `[]` to a stable constant: `const EMPTY_ARRAY: any[] = [];` and use `members={membersMap[org.id] || EMPTY_ARRAY}`.
   - Wrap `handleRestore` and `handlePermanentDelete` with `useCallback`.
3. **`src/components/superAdmin/OrgApplicationList.tsx`**: Wrap `handleApprove`, `handleReject`, `handleDelete`, `handleMoveToPending`, and `handleAiReanalyze` with `useCallback`. Convert the inline `onToggleImage` function to a memoized handler.
4. **`src/components/superAdmin/OrgBulkRegisterModal.tsx`**:
   - Extract the `<tr>` block inside `rows.map` into a new `memo`ized component (e.g., `OrgBulkRegisterRow`).
   - Wrap `updateCell` and `handlePaste` with `useCallback`.

## Verification Method

- **Code Review**: Ensure `React.memo` and `useCallback` are present in the exact files mentioned.
- **React DevTools Profiler**:
  - Open the "기관 관리" (OrgManagement) and toggle the `searchQuery` or a tab. Verify that unaffected `OrgCard` / `DeletedOrgCard` instances do not flash in the profiler.
  - Open "의견 관리" (FeedbackManagement) and toggle view mode. Verify `FeedbackItem` components don't re-render unless necessary.
  - In `OrgBulkRegisterModal`, paste 10 rows and type into one cell. Verify only that specific row re-renders, not all 10 rows.
