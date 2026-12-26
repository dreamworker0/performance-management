---
name: "data-migration-script"
description: "레거시 Firestore 컬렉션(organizations·users·holidays 등)의 기존 문서를 새 형식으로 일괄 갱신하는 일회성 배치 마이그레이션 스크립트 패턴. 신규 도메인(실적·이용자·사업) 스키마 변경은 여기가 아니라 Prisma 마이그레이션."
---

# data-migration-script 가이드

기존 데이터를 새 구조로 일괄 변환해야 할 때 쓰는 패턴이다.
**먼저 어느 저장소인지부터 가른다** — 이 앱은 저장소가 둘로 나뉘어 있고, 마이그레이션 방식이 완전히 다르다.

## 0. ⚠️ 가장 먼저: 신규 도메인인가, 레거시인가

| 대상 | 저장소 | 데이터 구조 변경 방법 |
|---|---|---|
| **신규 도메인** — 실적(PerformanceRecord)·이용자(Client)·사업(Category)·단체(Partner)·출석부(ProgramEnrollment)·상담(Counseling) | PostgreSQL (Cloud SQL) + Cloud Run | **Prisma 마이그레이션.** 이 스킬 아님. |
| **레거시 도메인** — 기관 신청·승인(organizations), 사용자(users), 공휴일(holidays), 알림(notifications), 슈퍼관리자(superAdmin), 캐시(cache) | Firestore | **이 스킬의 배치 스크립트.** |

> **신규 도메인 스키마·데이터 변경이면 이 스킬을 쓰지 말 것.**
> [api/prisma/schema.prisma](../../../api/prisma/schema.prisma) 를 고치고 `npm run api:db:migrate` 로 마이그레이션을 생성한다.
> 절차·순서는 [add-api-route 스킬 §5](../add-api-route/SKILL.md) 참고. 컬럼 추가·백필도 Prisma 마이그레이션 SQL(또는 마이그레이션 내 데이터 이관 SQL)로 처리하지, Firestore 배치로 하지 않는다.

아래 내용은 **레거시 Firestore 컬렉션에만** 해당한다. 수만 건 이상을 처리하므로 메모리 초과를 막기 위해 **Pagination + Batch Write**가 필수다.

## 1. 스크립트 작성 위치 및 환경
- 절대 클라이언트(React 앱)에서 돌리지 않는다 (실수 실행 방지, 권한 초과).
- 루트 [`scripts/`](../../../scripts) 에 `.ts` 파일로 만들고 `tsx`로 실행한다. (예: `npx tsx scripts/backfill-meal-personnel.ts`)
- 서버 SDK는 모듈형 `firebase-admin`을 쓴다 (`firebase-admin/app`, `firebase-admin/firestore`). 자격 증명은 `applicationDefault()` 또는 서비스 계정 `cert(...)`.
- 기존 실제 예시가 좋은 참고자료다: [scripts/archive/migrateCustomClaims.ts](../../../scripts/archive/migrateCustomClaims.ts), [scripts/archive/backfillFirstEmployee.ts](../../../scripts/archive/backfillFirstEmployee.ts).

## 2. 배치 스크립트 패턴 예시
> [!CAUTION]
> 프로덕션 DB를 다룰 때는 항상 1~2개 도큐먼트로 먼저 테스트하고 전체 배치를 실행하세요.
> 레거시 컬렉션 대부분은 멀티테넌트다 — 특정 기관만 대상이면 `where('organizationId', '==', ...)`로 반드시 좁힌다.

```typescript
// scripts/backfill-meal-personnel.ts
// 급식일지(mealServiceLogs) 레거시 문서에 personnel 필드가 없으면 기본값을 채운다.
// (패턴 예시다 — 이 컬렉션은 2026-10-15 PG로 옮겼다. 이관 백필 예는 api/scripts/archive/migrate-meal-service-logs.ts)
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

initializeApp({ credential: applicationDefault() });
const db = getFirestore();

async function migrate() {
  const BATCH_SIZE = 400;            // Firestore batch 최대 500. 여유를 둔다.
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  let totalProcessed = 0;

  while (true) {
    let q = db.collection('mealServiceLogs')
      .orderBy('__name__')            // 커서 페이지네이션엔 안정적 정렬 필수
      .limit(BATCH_SIZE);
    if (lastDoc) q = q.startAfter(lastDoc);

    const snapshot = await q.get();
    if (snapshot.empty) break;

    const batch = db.batch();
    let updates = 0;
    for (const doc of snapshot.docs) {
      const data = doc.data();
      // 변환 규칙: 이미 채워진 문서는 건너뛴다 (재실행 안전 = 멱등).
      if (data.personnel === undefined) {
        batch.update(doc.ref, { personnel: 0 });
        updates++;
      }
    }
    if (updates > 0) await batch.commit();

    totalProcessed += snapshot.docs.length;
    lastDoc = snapshot.docs[snapshot.docs.length - 1];
    console.log(`Processed ${totalProcessed} documents... (updated ${updates})`);
  }

  console.log('Migration finished.');
}

migrate().catch((err) => { console.error(err); process.exit(1); });
```

핵심 원칙:
- **멱등성**: 이미 변환된 문서를 건너뛰도록 조건을 둔다 (중단 후 재실행 안전).
- **커서 페이지네이션**: `orderBy('__name__')` + `startAfter(lastDoc)`. `offset`은 비용·성능상 금물.
- **부분 커밋 로깅**: 어디까지 처리했는지 콘솔에 남겨 중단 지점을 파악한다.

## 3. 에이전트 행동 지침
- "기존 데이터 필드 OOO을 XXX로 바꿔줘"라는 요청이 오면 **먼저 §0으로 저장소를 가른다.**
  - 신규 도메인이면 → Prisma 마이그레이션으로 안내 ([add-api-route §5](../add-api-route/SKILL.md)).
  - 레거시 Firestore면 → 앱 코드 수정만으로 끝나지 않는다. 기존 문서를 어떻게 갱신할지 사용자에게 확인하고, 이 스킬의 배치 패턴으로 스크립트를 작성한 뒤 `npx tsx scripts/...` 실행을 안내한다.
- 일회성 운영 스크립트는 Firestore 서버 SDK(firebase-admin)를 직접 쓴다. 앱 런타임 코드로 오지 않도록 `scripts/`·`api/scripts/`에 격리한다(프론트는 Firestore를 쓰지 않는다 — 2026-10-16 A5).
