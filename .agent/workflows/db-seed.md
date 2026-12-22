---
description: 개발용 PostgreSQL에 테스트 데이터를 넣는 절차
---

# 로컬 DB 시드 주입 (DB Seed)

실적·이용자·사업·단체 등 모든 도메인 데이터는 Neon PostgreSQL에 있다. 시드는 `api/src/lib/seed.ts`다.

> [!IMPORTANT]
> **`api/.env`의 `DATABASE_URL`은 운영이 아니라 Neon 개발 브랜치다.**
> 둘 다 같은 `ap-southeast-1`에 있어 호스트 문자열로는 구별되지 않는다 — 개발은 `ep-broad-sea-…`, 운영은 `ep-summer-sun-…`이다.
>
> 시드·마이그레이션 명령이 **어느 DB를 향하는지 스스로 말해 주지 않으므로**, 확실치 않으면 행 수로 확인한다. 판별 신호는 `performance_records`다 — 개발 0행, 운영 4,293행(2026-09-05 실측).
>
> 운영 상태를 볼 일이 있으면 `DATABASE_URL`을 그 세션에서만 덮어쓴다. 절차는 [cloud-run-deploy.md §6](cloud-run-deploy.md)에 있다. 운영에 시드를 넣는 일은 없다.

```bash
cd api && npm run db:seed
```

E2E용 데이터는 CI의 브라우저 잡이 일회성 DB에 같은 시드로 넣는다. 로컬에서 돌리는 방법은 [e2e/README.md](../../e2e/README.md)를 본다.
