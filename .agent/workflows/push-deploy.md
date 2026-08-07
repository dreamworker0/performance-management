---
description: master push 자동 배포 — 모니터링·실패 단계별 진단·재실행·롤백 (1차 배포 경로)
---

# /push-deploy — push 자동 배포 모니터링

`master`에 push하면 GitHub Actions(저장소 `dreamworker0/performance-management`)가 **CI 검증 → Hosting + Functions + Rules 자동 배포**를 수행한다. 이 워크플로는 push 이후의 모니터링과 실패 대응 절차다. 파이프라인 구성은 [rules/ci-cd.md](../rules/ci-cd.md) 참고.

> ⚠️ Cloud Run API(`api/`)와 Prisma 마이그레이션은 포함되지 않는다 — [cloud-run-deploy.md](cloud-run-deploy.md)로 별도.
>
> **자동화가 보류 중인 이유(2026-08-07 확인).** `deploy-api.yml`은 오랫동안 존재하지 않는 시크릿(`GCP_SA_KEY`)을 참조해 **한 번도 인증에 성공한 적이 없었다.** 실재하는 `FIREBASE_SERVICE_ACCOUNT`로 바꾸자 인증은 통과했지만, 그 SA(`firebase-adminsdk-fbsvc`)에는 `run.viewer`뿐이라 소스 배포가 막힌다(`cloudbuild.builds.create` 거부). 이 SA에 배포 권한을 얹으면 `firebaseauth.admin`과 임의 코드 배포 권한이 키 하나에 모여 위험해서 보류했다.
> **재개 조건**: 최소 권한 배포 전용 SA를 만들어 `GCP_SA_KEY`로 등록 → `credentials_json` 교체 → `deploy-api.yml`의 `on.push` 주석 해제. 배선(`migration-guard` → `deploy-api`)과 계약 테스트는 이미 준비돼 있다.

## 1. push 후 모니터링

```
gh run list --limit 2
gh run watch <Deploy 실행 ID> --exit-status
```

CI(린트·테스트·빌드)와 Deploy(프로덕션 배포)가 병렬로 돈다. **둘 다** success여야 한다.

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
