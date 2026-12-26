---
description: 개발용 PostgreSQL에 테스트 데이터를 넣는 절차
---

# 로컬 DB 시드 주입 (DB Seed)

실적·이용자·사업·단체 등 모든 도메인 데이터는 PostgreSQL에 있다(운영은 Cloud SQL, 로컬 개발은 Neon 개발 브랜치). 시드는 `api/src/lib/seed.ts`다.

> [!IMPORTANT]
> **`api/.env`의 `DATABASE_URL`은 운영이 아니라 Neon 개발 브랜치다.**
> 개발은 `ep-broad-sea-…`이고, 운영은 Cloud SQL `perfmgmt-prod`(DB 이름 `perfmgmt`)다. Auth Proxy를 켜면 **`127.0.0.1:5433`이 곧 운영**이므로, 주소가 로컬이라는 이유로 시드하지 않는다. `ep-summer-sun-…`은 2026-12-26까지 쓰던 옛 운영 DB로, 지금은 읽기 전용 사본이다.
>
> 시드·마이그레이션 명령이 **어느 DB를 향하는지 스스로 말해 주지 않으므로**, 확실치 않으면 행 수로 확인한다. 판별 신호는 `performance_records`다 — 개발 0행, 운영은 수천 행 이상(2026-09-05 실측 4,293행).
>
> 운영 상태를 볼 일이 있으면 `DATABASE_URL`을 그 세션에서만 덮어쓴다. 절차는 [cloud-run-deploy.md §6](cloud-run-deploy.md)에 있다. 운영에 시드를 넣는 일은 없다.

```bash
cd api && npm run db:seed
```

E2E용 데이터는 CI의 브라우저 잡이 일회성 DB에 같은 시드로 넣는다. 로컬에서 돌리는 방법은 [e2e/README.md](../../e2e/README.md)를 본다.
