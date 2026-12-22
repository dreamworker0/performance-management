---
description: 프리커밋 훅(Husky + lint-staged) 설치 및 관리
---

# Pre-commit Hook 설치/관리

이 워크플로우는 Husky + lint-staged 기반의 프리커밋 훅을 설치하거나 재설정할 때 사용한다.

## 설치 (최초 1회)

// turbo-all

1. Husky + lint-staged 설치:
```
npm install -D husky lint-staged
```
Working directory: `.`

2. Husky 초기화:
```
npx husky init
```
Working directory: `.`

3. 훅 파일 작성 (이미 저장소에 있으면 건너뛴다):
```powershell
Set-Content -Path ".husky/pre-commit" -Value "npm run type-check`nnpx lint-staged"
Set-Content -Path ".husky/pre-push" -Value "npm run test`nnpm run build`nnpm run audit"
```
Working directory: `.`

## lint-staged 설정

`package.json`의 `lint-staged`가 정본이다. 스테이징된 파일에 ESLint(`--fix`)와 관련 단위 테스트를 돌린다.

## 동작 방식

- `git commit` 실행 시 → Husky가 `.husky/pre-commit` 실행
- `npm run type-check` → 전체 타입 검사
- `npx lint-staged` → 스테이징된 파일만 ESLint 자동 수정 + 관련 테스트
- `git push` 실행 시 → `.husky/pre-push`가 테스트·빌드·보안 감사 실행
- 하나라도 실패하면 → 커밋 또는 푸시 차단

## 주의사항

- `--no-verify`로 훅을 건너뛰지 않는다. 실패 원인을 고친다
