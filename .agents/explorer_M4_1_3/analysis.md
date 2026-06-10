# 1. Observation
- `src/components/icons/index.tsx` (532 lines): Contains numerous stateless SVG components. None of the exported icons nor the base `<Icon>` wrapper use `React.memo`.
- `src/hooks/useEmployeeManager.ts` (386 lines): Exports a large object containing state and multiple handler functions (`fetchData`, `handleAddEmployee`, `handleUpdateEmployee`, etc.). None of these handler functions are wrapped in `useCallback`. Additionally, derived arrays like `filteredEmployees`, `unifiedList` and objects like `stats` are created inline on every render without `useMemo`.
- `src/hooks/useCategoryTree.ts` (361 lines): Exports an object containing handlers (`labelOf`, `handleDownloadTemplate`, `submitFullCreate`, `submitCreate`, `handleDelete`, `load`). None are wrapped in `useCallback`.
- `src/hooks/useClientBulkUpload.ts` (327 lines): Exports an object containing handlers (`resetBulk`, `handleBulkUpload`, `handleBulkConfirm`). None are wrapped in `useCallback`.
- `src/hooks/useSettings.ts` (204 lines): Exports handlers (`handleSave`, `handleRegenCode`, `handleAddHoliday`, `handleDeleteHoliday`). None are wrapped in `useCallback`. Only `handlePhoneChange` uses `useCallback`.
- File size check: Checked `src/App.tsx` (262 lines) and the above files. No component exceeds the > 800 lines threshold requiring a split. The `src/pages` directory does not exist.

# 2. Logic Chain
1. Stateless UI components like icons (`src/components/icons/index.tsx`) that accept props (like `className`) but have no internal state should be wrapped in `React.memo` to prevent unnecessary re-rendering when parent components re-render.
2. Custom hooks that export multiple handler functions should wrap those functions in `useCallback`. If a parent component uses the hook and passes the destructured handlers to memoized child components, the changing references on every render will cause those child components to re-render unnecessarily.
3. Heavy derived data computations or arrays created on every render in hooks (like `filteredEmployees` and `unifiedList` in `useEmployeeManager.ts`) should use `useMemo` to preserve referential equality and avoid re-calculating on every render.
4. As no file exceeded 800 lines, component splitting is not strictly necessary for the scope of this investigation.

# 3. Caveats
- Adding `useCallback` everywhere blindly can introduce overhead. It is only strictly necessary if the returned functions are passed down as props to child components that rely on referential equality (e.g., wrapped in `React.memo` or used in `useEffect` dependencies). However, given these are core hooks returning many handlers, it is a best practice to stabilize their return object's references.
- `src/components/icons/index.tsx` contains 50+ exported icons. Wrapping all of them might require a quick refactoring script rather than manual edits.

# 4. Conclusion
To optimize rendering (Milestone 4.1):
1. **Memoize Icons**: Wrap the base `<Icon>` component and all exported icon components in `src/components/icons/index.tsx` with `React.memo`.
2. **Memoize Hook Handlers**: Wrap all handler functions returned by `useEmployeeManager.ts`, `useCategoryTree.ts`, `useClientBulkUpload.ts`, and `useSettings.ts` in `useCallback`.
3. **Memoize Derived State**: Use `useMemo` for derived lists and objects in `useEmployeeManager.ts` (e.g., `unifiedList`, `filteredEmployees`, `admins`, `stats`).
4. **Component Splitting**: No splitting is required as no files exceed the 800-line threshold.

# 5. Verification Method
1. Inspect the modified files to ensure `React.memo`, `useCallback`, and `useMemo` are imported and correctly applied.
2. Run `npm run lint` and `npx tsc --noEmit` to ensure no dependency arrays are missing or incorrectly specified in the hooks.
3. Run `npm run build` to verify the build completes successfully.
