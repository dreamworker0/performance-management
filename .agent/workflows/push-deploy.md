---
description: PR 머지 후 자동 배포 — 모니터링·실패 단계별 진단·재실행·롤백 (1차 배포 경로)
---

# /push-deploy — PR 머지 후 자동 배포 모니터링

PR을 머지해 `master`가 바뀌면 GitHub Actions(저장소 `dreamworker0/performance-management`)가 **CI 검증 → Hosting + Functions + Rules 자동 배포**를 수행한다. 이 워크플로는 머지 이후의 모니터링과 실패 대응 절차다. 파이프라인 구성은 [rules/ci-cd.md](../rules/ci-cd.md) 참고.

> ⚠️ Cloud Run API(`api/`)는 **이 워크플로(`Deploy`)가 아니라 별도 워크플로(`Deploy API — Cloud Run`)**로
> 나간다. 같은 CI 성공을 받아 나란히 도는 두 번째 사슬이므로, 머지 후에는 두 run을 **모두** 확인한다.
> 절차·게이트 조건은 [cloud-run-deploy.md](cloud-run-deploy.md).
>
> Prisma 마이그레이션은 여전히 수동이다(CLAUDE.md 절대 규칙 2). 운영에 미적용 마이그레이션이
> 섞이면 `migration-guard`가 API 자동 배포를 **실패시킨다** — 조용히 건너뛰지 않는다.
>
> 경위(2026-08-07~09-04): `deploy-api.yml`은 오랫동안 존재하지 않는 시크릿(`GCP_SA_KEY`)을 참조해 한 번도 인증에 성공한 적이 없었고, 배포 권한을 `firebase-adminsdk-fbsvc`에 얹는 것은 `firebaseauth.admin`과 임의 코드 배포 권한을 키 하나에 모으는 일이라 보류했다. 최소 권한 배포 전용 SA(`api-deployer@`)가 등록되고 DB 통합 테스트가 CI에 편성되면서 두 보류 사유가 모두 해소돼 자동 배포를 켰다.

## 1. 머지 후 모니터링

```
gh run list --branch master --limit 5
gh run watch <Deploy 실행 ID> --exit-status
gh run watch <Deploy API 실행 ID> --exit-status
```

CI가 성공한 뒤에 Deploy와 Deploy API가 시작된다. **셋 다** 확인한다. `api/`가 바뀌지 않았으면 Deploy API의 `deploy-api` 잡은 건너뛴다(정상).

## 2. 실패 시 진단

```
gh run view <ID> --log-failed | head -40
```

실패 단계별 원인·해결 (2026-06-13 파이프라인 복구 때 실제 겪은 사례):

| 실패 단계 | 원인 후보 | 해결 |
|---|---|---|
| Secret scan | gitleaks 탐지 — 진짜 유출인지 **먼저 전수 확인** | 진짜면 즉시 키 회전 + 이력 정리. 오탐(문서 예시·공개 웹 API 키)이면 `.gitleaks.toml` 허용 목록에 경로 추가 |
| Unit tests (루트) | api 테스트가 루트로 새어 들어옴 | vitest.config.js exclude에 `**/api/**` 있는지 확인 |
| API unit tests | api 의존성/Prisma client 미생성, `firebase-service-account.json` 의존 코드 | CI 스텝에 `npm ci` + `prisma generate` 확인. SA 파일은 `existsSync` 가드 (firebaseAdmin.ts 패턴) |
| E2E | 공개 페이지 카피 변경 후 스펙 미동기화 | [write-test §7](../skills/write-test/SKILL.md) — 실제 카피로 단언 갱신 |
| Deploy Hosting 403 | 배포 SA에 `run.services.get` 없음 (/api rewrite 확정용) | SA에 `roles/run.viewer` 부여 |
| Deploy Functions: `lib/.../index.js 없음` | firebase.json `functions.predeploy` 훅 삭제됨 | predeploy 훅 복원 |
| Deploy Functions: scheduler 403 | 스케줄 함수 잡 갱신 권한 없음 | SA에 `roles/cloudscheduler.admin` 부여 |
| Deploy Functions: Billing API 403 | Cloud Billing API 비활성 | `gcloud services enable cloudbilling.googleapis.com` |

## 3. 재실행 (인프라 원인을 고친 경우)

코드 수정 없이 권한·API 활성화로 해결했다면 실패한 잡만 재실행:
```
gh run rerun <ID> --failed
```

## 4. 배포 후 확인

```
curl -s -o /dev/null -w "%{http_code}" https://performance-management-e52ed.web.app/   # 200
```

## 5. 롤백

- **코드 문제**: `git revert <커밋>` 후 push — 자동 배포가 이전 상태를 다시 배포한다 (가장 안전).
- **Hosting만 급히**: Firebase Console → Hosting → 릴리스 기록에서 이전 버전 롤백.
- **Cloud Run API**: [rollback.md](rollback.md) 참고 (`gcloud run services update-traffic`).
