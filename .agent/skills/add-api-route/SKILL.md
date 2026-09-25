---
name: add-api-route
description: Cloud Run API(api/src/routes/)에 새 라우트를 추가하는 절차와 컨벤션. Zod 스키마, 권한 게이트, 조직 격리, routes/index.ts 등록, 테스트 작성까지.
---

# Cloud Run API 라우트 추가 스킬

신규 도메인(이용자·사업·실적·단체·상담)은 모두 [api/](../../../api/) Cloud Run 서비스에 살고, Prisma + PostgreSQL을 쓴다. 레거시 Firestore 도메인과는 절대 섞지 않는다 → [CLAUDE.md "절대 규칙"](../../../CLAUDE.md) 참고.

## 1. 디렉토리 구조

```
api/src/
├── routes/
│   ├── index.ts            ← 모든 라우터 등록 진입점 (필수 추가)
│   ├── enrollments.ts      ← 기준 예시 (게이트·파싱·호출·응답만)
│   └── 신규파일.ts         ← 여기에 작성 — Prisma import 금지
├── services/
│   ├── enrollmentService.ts ← 기준 예시 (Prisma 접근은 전부 여기)
│   └── 신규Service.ts      ← organizationId를 첫 인자로 받는다
├── lib/
│   ├── prisma.ts           ← Prisma 싱글톤 — **서비스에서만** import
│   ├── httpError.ts        ← isHttpError 가드 — throw {status, message} 처리
│   └── sentry.ts           ← captureApiError — errorHandler가 자동 호출
├── middleware/
│   ├── auth.ts             ← AuthenticatedRequest, Role, requireAdmin, requireSuperAdmin, requirePagePermission, scopeCategoriesForRole, canEditRecord
│   └── errorHandler.ts     ← ZodError → 400, Prisma P2002/P2025/P2003 → 409/404/400, 5xx → Sentry 자동
└── __tests__/              ← 라우트 통합 테스트 (write-test 스킬 참조)
```

> **라우터는 게이트·파싱·호출·응답만 한다**(CLAUDE.md 디렉토리 컨벤션). `routes/*.ts`에서 `lib/prisma`를 import하면 `.claude/hooks/router-prisma.mjs`가 경고한다. 예전 위반 8곳은 2026-09-25에 모두 서비스로 옮겨 동결 목록이 비었다 — 다시 채우지 않는다(CI `routerLayering.test.ts`가 막는다).

## 2. 표준 구조 — 라우터 + 서비스

```ts
// api/src/routes/myDomain.ts
import { Router } from 'express';
import { z } from 'zod';
import type { Request, Response, NextFunction } from 'express';
import { isHttpError } from '../lib/httpError.js';      // ⚠️ ESM이라 .js 확장자 필수
import type { AuthenticatedRequest } from '../middleware/auth.js';
import { requirePagePermission } from '../middleware/auth.js';
import { listItems, createItem } from '../services/myDomainService.js';

const router = Router();

const CreateSchema = z.object({
  name: z.string().trim().min(1).max(50),
});

/** 4xx는 서비스가 던지고 여기서 같은 형태로 되돌린다. */
function handle(err: unknown, res: Response, next: NextFunction): void {
  if (isHttpError(err)) { res.status(err.status).json({ error: err.message }); return; }
  next(err);  // Prisma·Zod 등은 errorHandler로 위임 → Sentry
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.json(await listItems(r.organizationId, r));
  } catch (err) { handle(err, res, next); }
});

router.post('/', requirePagePermission('myDomain', 'write'), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const r = req as AuthenticatedRequest;
    if (!r.organizationId) { res.status(403).json({ error: '기관 정보가 없습니다.' }); return; }
    res.status(201).json(await createItem(r.organizationId, r, CreateSchema.parse(req.body)));
  } catch (err) { handle(err, res, next); }
});

export default router;
```

```ts
// api/src/services/myDomainService.ts
import { prisma } from '../lib/prisma.js';
import type { AuthenticatedRequest } from '../middleware/auth.js';

export async function listItems(organizationId: string, _r: AuthenticatedRequest) {
  return prisma.someEntity.findMany({ where: { organizationId }, take: 500 });
}

export async function updateItem(organizationId: string, id: string, data: { name: string }) {
  // 단건도 findFirst + organizationId — 쿼리 수준에서 타 기관을 차단한다
  const existing = await prisma.someEntity.findFirst({ where: { id, organizationId } });
  if (!existing) throw { status: 404, message: '리소스를 찾을 수 없습니다.' };
  return prisma.someEntity.update({ where: { id }, data });
}
```

## 3. 절대 규칙 (보안 회귀 방지)

### 3.1 모든 쿼리에 `organizationId` 포함

> ⚠️ 누락 시 타 기관 데이터가 노출된다. CLAUDE.md "절대 규칙 1번", `api/src/__tests__/orgIsolation.test.ts`가 정적으로 강제.

```ts
// ❌ 잘못된 예
const clients = await prisma.client.findMany();

// ❌ 피할 예 — findUnique 뒤 메모리 비교. 비교 한 줄이 빠지면 곧바로 교차 기관 노출이고,
//    orgIsolation.test.ts 가 테넌트 모델의 findUnique 에 where.organizationId 가 없으면 CI 에서 막는다
const existing = await prisma.client.findUnique({ where: { id } });
if (!existing || existing.organizationId !== organizationId) throw { status: 404, message: '...' };

// ✅ 올바른 예 — 쿼리 조건에 organizationId
const existing = await prisma.client.findFirst({ where: { id, organizationId } });
if (!existing) throw { status: 404, message: '이용자를 찾을 수 없습니다.' };
```

목록 조회에는 `take` 상한을 둔다(무제한 `findMany` 금지).

### 3.2 instructor 역할은 스코프로 좁힌다

카테고리(사업) 기반 데이터는 [scopeCategoriesForRole](../../../api/src/middleware/auth.ts) 호출:

```ts
const scope = await scopeCategoriesForRole(organizationId, r.role, r.uid);
// 서비스 안에서
const records = await prisma.performanceRecord.findMany({
  where: {
    organizationId,
    ...(scope.id ? { categoryId: scope.id } : {}),
  },
});
```

### 3.3 실적 수정·삭제는 `canEditRecord`로 게이트

```ts
// 서비스 안에서
if (!canEditRecord(existing, r)) {
  throw { status: 403, message: '본인이 작성한 실적만 수정할 수 있습니다.' };
}
```

### 3.4 throw `{status, message}` 패턴 + isHttpError로 처리

서비스는 객체로 throw, 라우트 핸들러(§2의 `handle`)에서 `isHttpError`로 좁힌다:

```ts
} catch (err) {
  if (isHttpError(err)) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  next(err);  // 외부 라이브러리 에러(Prisma, Zod 등)는 errorHandler로 위임 → Sentry
}
```

### 3.5 catch 핸들러는 `catch (err)`로 받고 narrow

```ts
// ❌ 사용 금지
} catch (err: any) {
  toast.error(err?.message ?? '실패');
}

// ✅ 권장
} catch (err) {
  toast.error(err instanceof Error ? err.message : '실패');
}
```

## 4. routes/index.ts 등록 (필수)

> ⚠️ 등록을 빠뜨리면 Cloud Run에 노출되지 않는다. CLAUDE.md "절대 규칙 3번"으로 강제됨.

```ts
// api/src/routes/index.ts
import myNewDomain from './myNewDomain.js';
// ...
router.use('/my-new-domain', authenticate, myNewDomain);
```

## 5. Prisma 스키마 → 마이그레이션 → 라우트

데이터 모델 변경이 필요하면 순서를 지킨다:

1. [api/prisma/schema.prisma](../../../api/prisma/schema.prisma) 수정
2. `npm run api:db:migrate -- --name 변경설명` (개발 DB 반영)
3. 생성된 `api/prisma/migrations/*/migration.sql`에 **멱등 가드를 손으로 붙인다** — `IF NOT EXISTS`/`IF EXISTS`, `CREATE TYPE`·`ADD CONSTRAINT`는 `DO $$` 블록(CLAUDE.md 절대 규칙 8번, `scripts/check-migration-ddl.ts`가 CI에서 강제)
4. 서비스 → 라우트 작성 → 테스트
5. 운영 DB 반영은 `.github/workflows/deploy-api.yml`의 `migrate_only`로 따로 돌린다(CLAUDE.md 절대 규칙 2번 — additive는 migrate → deploy, 파괴적 변경은 deploy → 확인 → migrate)

## 6. 테스트 작성 (필수)

새 라우트는 supertest + prisma mock 통합 테스트를 함께 작성한다. 패턴은 [write-test 스킬](../write-test/SKILL.md)의 "Cloud Run API" 섹션 참조.

**테스트해야 할 분기**:
- organizationId 누락 → 403
- 타 기관 리소스 접근 시도 → 404
- instructor 비담당 → 403
- Zod 검증 실패 → 400
- 정상 흐름 → 2xx
- Prisma P2002 (unique violation) → 409 한국어 메시지

## 7. 클라이언트 측 연결

API 호출은 [src/lib/api/](../../../src/lib/api/) 경유. fetch 직접 호출 금지(CLAUDE.md 절대 규칙 6번). 새 도메인이면:

```ts
// src/lib/api/myDomain.ts
import { apiFetch } from './client';
import type { MyEntity } from '../../types/myDomain';

export function getMyEntities(): Promise<MyEntity[]> {
  return apiFetch('/my-new-domain');
}
```

## 8. 체크리스트

- [ ] `api/src/services/<도메인>Service.ts` 작성 (Prisma는 여기서만, `organizationId` 첫 인자)
- [ ] `api/src/routes/<도메인>.ts` 작성 (Prisma import 없음)
- [ ] Zod 스키마로 입력 검증
- [ ] 모든 쿼리에 `organizationId` 포함
- [ ] instructor 스코프(`scopeCategoriesForRole`) 적용 — 카테고리 기반이면
- [ ] 수정·삭제는 본인 소유 확인 + `canEditRecord` (실적이면)
- [ ] 개인정보(연락처·주소 등) 필드를 다루면 → [rules/pii-encryption.md](../../rules/pii-encryption.md) (raw 쿼리·DB 검색 제약 확인)
- [ ] `routes/index.ts`에 등록
- [ ] 통합 테스트(`api/src/__tests__/<도메인>.routes.test.ts`) 작성
- [ ] `src/lib/api/<도메인>.ts` 클라이언트 함수 추가
- [ ] `src/types/<도메인>.ts` 타입 정의

## 참고

- 기준 예시: [routes/enrollments.ts](../../../api/src/routes/enrollments.ts) + [services/enrollmentService.ts](../../../api/src/services/enrollmentService.ts)
- 권한 미들웨어: [auth.ts](../../../api/src/middleware/auth.ts)
- 테스트 패턴: [write-test 스킬](../write-test/SKILL.md)
