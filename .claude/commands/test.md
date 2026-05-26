---
description: Vitest 단위 + Playwright E2E 테스트 실행
---

[.agent/workflows/test.md](../../.agent/workflows/test.md) 절차에 따라 `npm test`(프론트 Vitest) → `functions/` Vitest → `npm run test:e2e`(Playwright) 순으로 실행한다. 변경 범위만 좁혀 돌릴 때는 `npx vitest <pattern>` 사용.
