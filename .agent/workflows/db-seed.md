---
description: Firebase 로컬 Emulator에 프론트엔드 및 E2E 테스트용 더미 데이터를 자동 주입하는 스크립트 도우미
---

# 로컬 DB 시드 주입 스크립트 (DB Seed)

로컬 개발(Local Emulator) 서버에 개발 및 E2E 테스트 목적으로 가상의 데이터를 주입합니다.
UI를 검증하거나 E2E 테스트 오프라인/엣지 케이스 시나리오를 만들 때 매우 유용합니다.

> [!WARNING]
> 이 스크립트는 **반드시 로컬 Emulator 환경**(`FIRESTORE_EMULATOR_HOST`)을 타겟으로 실행해야 합니다. 실제 프로덕션 DB에 실행되지 않도록 주의하세요!

## 1. 전제 조건
- **신규 도메인(실적·이용자·사업·단체·출석부·상담)은 Neon PostgreSQL**이다. 이 데이터 시드는 `cd api && npm run db:seed`(`api/src/lib/seed.ts`)로 넣는다.

> [!IMPORTANT]
> **`api/.env`의 `DATABASE_URL`은 운영이 아니라 Neon 개발 브랜치다.**
> 둘 다 같은 `ap-southeast-1`에 있어 호스트 문자열로는 구별되지 않는다 — 개발은 `ep-broad-sea-…`, 운영은 `ep-summer-sun-…`이다.
>
> 시드·마이그레이션 명령이 **어느 DB를 향하는지 스스로 말해 주지 않으므로**, 확실치 않으면 행 수로 확인한다. 판별 신호는 `performance_records`다 — 개발 0행, 운영 4,293행(2026-09-05 실측).
>
> 운영 상태를 볼 일이 있으면 `DATABASE_URL`을 그 세션에서만 덮어쓴다. 절차는 [cloud-run-deploy.md §6](cloud-run-deploy.md)에 있다. 운영에 시드를 넣는 일은 없다.
- **아래 Firestore Emulator 시드는 레거시 도메인 전용**(기관 신청·승인, 사용자, 공휴일 캐시 등). Firebase Local Emulator가 실행 중이어야 한다 (`npx firebase emulators:start`).

## 2. 시드 스크립트 생성 (최초 1회)
만약 주입용 스크립트 파일명(`scripts/seed-db.js` 또는 `ts`)이 없다면, 에이전트가 다음과 같은 형태의 스크립트를 프로젝트 `scripts` 하위에 작성하도록 유도합니다.

```javascript
// scripts/seed-db.js (예시)
const admin = require("firebase-admin");
process.env.FIRESTORE_EMULATOR_HOST = "localhost:8080"; 
admin.initializeApp({ projectId: "demo-project" });
const db = admin.firestore();

async function seed() {
  const users = ["test1@example.com", "test2@example.com"];
  // 1. 기관·사용자 셋업 (organizations, users)
  // 2. 공휴일·캐시 등 레거시 Firestore 컬렉션 주입
  //    (실적·이용자 등 신규 도메인은 api/ 의 db:seed 로 별도 주입)
  console.log("Seeding complete.");
}
seed();
```

## 3. 시드 스크립트 실행
스크립트가 준비되어 있다면 아래 명령어로 즉시 주입합니다.

```bash
// turbo
node scripts/seed-db.js
```

---
> **완료 메세지**
> 더미 데이터 주입이 완료되었습니다. 대시보드를 새로고침하여 데이터가 정상적으로 화면에 렌더링되는지 확인해 주세요.
