---
description: 실적관리프로그램 프로덕션 배포 — 1차 경로는 push 자동배포, 이 문서는 문서 갱신 + push + 모니터링 절차
---

> 📋 **배포 전 체크리스트**: 실행 전에 [agents.md §4 배포 시](../agents.md) 항목을 모두 확인한다.

// turbo-all

> 🔄 **2026-06-13부터 배포의 1차 경로는 `master` push다.** push하면 GitHub Actions가 검증(테스트·E2E·번들·감사) 후 Hosting + Functions + Rules를 자동 배포한다. 아래 STEP 2의 수동 firebase deploy는 **CI가 죽었을 때의 비상 경로**다. 상세 파이프라인은 [rules/ci-cd.md](../rules/ci-cd.md), 모니터링·트러블슈팅은 [push-deploy.md](push-deploy.md) 참고.
>
> ⚠️ Cloud Run API(`api/`)도 CI 성공 뒤 `deploy-api.yml`로 **자동 배포된다** — `api/`가 실제로 바뀐 경우에만. 운영에 미적용 Prisma 마이그레이션이 섞이면 `migration-guard`가 자동 경로를 끊으므로, [cloud-run-deploy.md](cloud-run-deploy.md)의 순서(additive: `migrate_only` → `deploy_only`)로 직접 돌린다. `npm run api:db:migrate`는 개발 DB용이다.

### --- [STEP 0: 프리-배포 문서화 과정] ---

1. Update Documentations
   - **지시사항**: 에이전트는 본격적인 배포를 시작하기 전, 다음 항목들을 갱신해야 합니다.
     - **사용자 앱 내 알림 문서**: `업데이트 소식`, `자주 하는 질문`, `사용 설명서` (최근 작업 내역 반영)
     - **개발/프로젝트 문서**: `CHANGELOG.md`, `README.md` (가장 마지막 수정 이후의 개선사항 요약 반영)
   - 작업 내용을 모두 갱신한 후 다음 단계로 넘어갑니다.

2. Commit Changes
   - **지시사항**: 위 문서 갱신이 완료되면 모든 변경점을 스테이징하고 커밋합니다. (커밋 메시지가 필요할 경우 "chore: 배포 전 문서 갱신 및 릴리즈 준비" 사용을 권장)
   - `master`에 있다면 먼저 작업 브랜치를 만든다 (`master`는 보호돼 있어 여기에 커밋하면 push할 수 없다. 이미 작업 브랜치면 건너뛴다):
```
git switch -c <브랜치>
```
```
git add . ; git commit -m "chore: 배포 전 문서 및 환경 갱신 완료"
```
Working directory: `.`

### --- [STEP 1: PR 머지로 자동 배포 (1차 경로)] ---

3. PR을 만들어 머지 (`master`는 보호돼 있어 직접 push할 수 없다. 작업 브랜치에서 실행):
```
git push -u origin HEAD
gh pr create --base master --fill
```
CI가 통과하고 사용자가 승인하면 `gh pr create`가 출력한 번호로 머지한다:
```
gh pr merge <번호> --squash --delete-branch
```
Working directory: `.`

4. CI·배포 모니터링 (CI가 끝난 뒤 Deploy와 Deploy API가 시작된다. 셋 다 확인):
```
gh run list --limit 5; gh run watch $(gh run list --workflow "Deploy — 프로덕션 배포" --limit 1 --json databaseId --jq '.[0].databaseId') --exit-status
```
Working directory: `.`
⚠️ 실패 시 `gh run view <id> --log-failed`로 실패 단계 확인 → [push-deploy.md §트러블슈팅](push-deploy.md) 참고. 인프라 원인(권한 등)을 고친 경우 `gh run rerun <id> --failed`로 실패 잡만 재실행.

5. 배포 후 확인:
```
curl -s https://performance-management-e52ed.web.app/ -o /dev/null -w "%{http_code}"
```
기대값 200. 끝 — 평시 배포는 여기서 종료.

### --- [STEP 2: 수동 배포 (비상 경로 — CI 불능 시에만)] ---

> 💡 **Node 22 LTS 권장** (Functions·Cloud Run 런타임과 일치). Node 24도 빌드 가능하다 — 과거 Rollup 스택 오버플로우는 Vite 8 전환으로 해소됐다.
>
> 💡 **특정 표면만** 수동 배포하려면 원자 워크플로를 쓴다: Hosting=[deploy-hosting.md](deploy-hosting.md), Rules=[deploy-rules.md](deploy-rules.md), Functions=[deploy-functions.md](deploy-functions.md). 아래 STEP 2는 이들을 한 번에 수행하는 통합 폴백이다.

6. Activate fnm + Switch to Node 22 LTS:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22
```
Working directory: `.`

> [!IMPORTANT]
> 프로덕션 빌드 시 Sentry 소스맵을 원활히 업로드하려면 환경변수(또는 `.env.local`)에 `SENTRY_AUTH_TOKEN`이 설정되어 있어야 합니다.

7. Build for production:
```
npm run build
```
Working directory: `.`

8. Deploy Rules + Hosting:
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22; firebase deploy --only "firestore,storage,hosting"
```
Working directory: `.`
⚠️ exit code 1로 실패하면 최대 2회 재시도한다.

9. Deploy Functions (빌드는 firebase.json predeploy 훅이 자동 수행):
```
fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression; fnm use 22; firebase deploy --only functions
```
Working directory: `.`
⚠️ exit code 1로 실패하면 최대 2회 재시도한다.
💡 `functions/` 디렉터리에 변경이 없으면 이 단계를 **건너뛴다**.
