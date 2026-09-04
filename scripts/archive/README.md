# scripts/archive — 실행이 끝난 일회성 스크립트

여기 있는 것들은 **한 번 돌리고 목적을 다한** 마이그레이션·백필 스크립트다.
지우지 않고 남겨 두는 이유는 두 가지다.

1. **무엇을 어떻게 옮겼는지가 기록이다.** 데이터가 이상할 때 "그때 무슨 규칙으로
   변환했나"를 확인할 곳이 필요하다.
2. **다음 마이그레이션의 본보기다.** 새 스크립트를 쓸 때
   [.agent/skills/data-migration-script/SKILL.md](../../.agent/skills/data-migration-script/SKILL.md)가
   여기를 가리킨다.

`scripts/` 최상위에는 **지금도 돌리는 것만** 둔다. 둘이 섞여 있으면 어느 것이 살아 있는
도구인지 매번 파일을 열어 봐야 한다.

| 파일 | 한 일 |
|---|---|
| `migrateCustomClaims.ts` | Auth Custom Claims 스키마 이행 |
| `migrateOrgWorkflowToPg.ts` | 기관 승인 워크플로 Firestore → PostgreSQL 백필 |
| `migrateUsersMirrorRemoval.ts` | Firestore users 미러 제거 후 잔여 데이터 정리 |
| `backfillFirstEmployee.ts` | 기관별 최초 직원 레코드 백필 |
| `linkYiMongRyeong.mjs` | 특정 기관 데이터 연결 (1회성 운영 처리) |
| `setupInviteCode.mjs` | 초대 코드 초기 발급 |
| `syncFirestoreAndRdb.mjs` | Firestore ↔ RDB 정합성 맞추기 |

**다시 돌리지 말 것.** 대부분 멱등하지 않고, 당시 스키마를 전제한다.
