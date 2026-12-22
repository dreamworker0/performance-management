# api/scripts/archive — 실행이 끝난 이관 스크립트

한 번 돌리고 목적을 다한 백필·점검 스크립트다. **다시 돌리지 말 것** — 당시 스키마를 전제한다.
남겨 두는 이유는 [scripts/archive/README.md](../../../scripts/archive/README.md)와 같다
(무엇을 어떻게 옮겼는지의 기록, 다음 이관의 본보기).

| 파일 | 한 일 |
|---|---|
| `migrate-secrets-to-secret-manager.sh` | Cloud Run 평문 환경변수 → Secret Manager |
| `migrate-flat-categories-to-tree.ts` | 평면 사업 목록 → 관항목 트리 |
| `migrate-feedback.ts` | 피드백 Firestore → PostgreSQL |
| `check-preregistered-a0.ts`, `migrate-pre-registered.ts` | 직원 사전 등록 사전 점검·이관 (2026-10-14) |
| `check-meal-service-logs-a0.ts`, `migrate-meal-service-logs.ts` | 급식 운영일지 사전 점검·이관 (2026-10-15) |
| `migrate-custom-holidays.ts` | 기관 휴일 이관 (2026-10-16) |

`api/prisma/migrations/`의 SQL 주석은 옮기기 전 경로(`api/scripts/…`)를 가리킨다. 적용된
마이그레이션 파일은 체크섬 때문에 고치지 않는다.
