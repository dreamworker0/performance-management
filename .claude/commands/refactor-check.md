---
description: 800줄 넘는 거대 컴포넌트 자동 탐색·진단·분리 시나리오 제안
---

[.agent/workflows/refactor-check.md](../../.agent/workflows/refactor-check.md) 4단계(스캔 → God Component 진단 → 권고 보고서 → lint/tsc/build 검증)를 그대로 실행한다. 분리 패턴은 [.agent/skills/refactoring-guideline/SKILL.md](../../.agent/skills/refactoring-guideline/SKILL.md)의 3-Layer 모델(`hooks/` + 서브 모달 + `*Helpers.tsx`)을 따른다.
