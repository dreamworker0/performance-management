# 프리커밋 훅 (Pre-commit Hook)

Git 커밋 전에 자동으로 실행되는 검증 게이트. `Husky` + `lint-staged`로 구현.

## 1. 검증 범위

| 훅 | 실행하는 것 |
|---|---|
| `.husky/pre-commit` | `npm run type-check` → `npx lint-staged` |
| `.husky/pre-push` | `npm run test` → `npm run build` → `npm run audit` |

`lint-staged`는 스테이징된 파일에 ESLint(`--fix`)와 관련 단위 테스트를 돌린다. 설정은 `package.json`의 `lint-staged`가 정본이다.

> `git worktree`로 만든 작업 사본에서는 훅이 돌지 않을 수 있다. 그때는 같은 명령을 직접 돌린다.

## 2. 설치·재설치

`/pre-commit` 워크플로우 참고.
