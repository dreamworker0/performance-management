# 의존성 메이저 스큐 — 업그레이드 접점 조사 (2026-09-05)

2차 감사([2026-09-05-round2-audit-scorecard.md](2026-09-05-round2-audit-scorecard.md)) W7의 산출물. **읽기 전용 조사다 — 이 문서를 만들면서 어떤 패키지도 올리지 않았고 `package.json`을 수정하지 않았다.**

목적은 "올리자"가 아니라 **각 스큐가 정확히 무엇을 깨뜨리는지 코드에서 찍어** 각각이 독립 작업이 될 만큼 구체적으로 만드는 것이다.

## 현재 스큐

| 패키지 | root | api | functions |
|---|---|---|---|
| `zod` | ^4.5.4 | **^3.24.0** | — |
| `@prisma/client` · `prisma` | — | **^5.22.0** | — |
| `@sentry/node` | — | **^8.45.0** | **^10.70.0** |
| `@sentry/react` | ^10.72.0 | — | — |
| `firebase-admin` | ^14.3.0 | ^14.2.0 | **^13.0.0** |
| `typescript` | ^6.0.3 | ^6.0.3 | ^6.0.3 (일치 ✓) |

`npm run audit` (root·functions·api 셋 다 스캔): **critical 0 · high 0 · moderate 49**. 보안 압박은 없다 — 이 조사는 유지보수 라인 이탈 방지가 목적이다.

---

## 1. Prisma 5.22 → 6/7 (api)

**우선순위: 중.** 5.x는 유지보수 종료 라인이지만 당장 깨지는 것은 없다.

### 대표 breaking 두 개 — 둘 다 해당 없음

**① 암시적 m:n 관계 변경 → 해당 없음.** `schema.prisma`의 모든 모델을 양방향 대조한 결과 **암시적 m:n 0건**이다. 배열 필드는 전부 1:N의 역방향이거나 스칼라 배열(`String[]`)이다.

**② Node 최소 버전 → 해당 없음.** 설치본 `@prisma/client@5.22.0`의 `engines`는 `node >=16.13`이고, 운영은 Cloud Run Node 22다. Prisma 6/7이 요구하는 Node 18+/20+를 이미 만족한다.

### 실제로 봐야 할 곳

**`$extends` — `api/src/lib/prisma.ts:70`** 한 곳뿐이다. `query.$allModels.$allOperations` 형태로 soft delete 자동 주입과 PII 투명 암·복호화를 동시에 건다. 이 확장 API는 5→6에서 안정적이지만, **이 파일이 앱 전체의 데이터 접근을 감싸고 있어 회귀 시 영향 범위가 가장 넓다.**

기존 방어: `api/src/__tests__/integration/dbConstraints.integration.test.ts`가 중첩 경유 복호화를 검증한다(CI에 PostgreSQL 컨테이너가 붙어 있어 실제로 돈다).

또 하나 — 그 파일 주석이 밝히듯 Prisma의 result 확장이 relation 경유 조회에 적용되지 않는 버그([prisma/prisma#25479](https://github.com/prisma/prisma/issues/25479))를 우회하려고 **결과 후처리 방식**을 쓴다. 6/7에서 그 버그가 고쳐졌다면 우회를 걷어낼 수 있다 — 업그레이드의 부수적 이득이 될 수 있으니 함께 확인한다.

**작업 순서 제안**
1. `prisma migrate dev` 없이 `@prisma/client`·`prisma`만 6으로 올리고 `prisma generate` → `npx tsc --noEmit`으로 타입 파손 확인
2. `cd api && npx vitest run` (통합 포함)
3. `$extends` 동작을 통합 테스트로 확인 — 특히 soft delete 자동 주입과 relation 경유 복호화
4. 7은 6이 안정된 뒤 별도로

---

## 2. zod 3 → 4 (api)

**우선순위: 상.** 접점이 **한 곳뿐**이라 가장 값싸고, root가 이미 4라 스큐 해소 효과가 크다.

### 실제 접점 — 1건

**`api/src/middleware/errorHandler.ts:34`**
```ts
if (err instanceof ZodError) {
  res.status(400).json({
    error: '입력값이 올바르지 않습니다.',
    details: err.flatten().fieldErrors,   // ← zod 4에서 형태가 바뀐다
  });
```

zod 4에서 `.flatten()`은 최상위 함수(`z.flattenError(err)`)로 옮겨졌다. **응답 본문의 `details` 모양이 바뀌면 프론트가 그것을 읽고 있는지 함께 확인해야 한다.**

### 접점이 아닌 것 (오탐)

| 위치 | 왜 아닌가 |
|---|---|
| `api/src/routes/clients.ts:107` `result.error.issues[0]` | `.issues`는 zod 4에도 그대로 있다 |
| `api/src/routes/publicFeedbacks.ts:29` `parsed.error.issues[0]` | 〃 |
| `api/src/routes/performanceRecords.ts:259·279·299` `result.errors` | **zod가 아니다** — `bulkCreateAggregate` 등이 돌려주는 자체 결과 객체다 |
| `api/src/lib/sentry.ts:25` `type === 'ZodError'` | 클래스 이름은 4에서도 `ZodError` |

루트(zod 4)는 `flatten()`을 **한 곳도 쓰지 않는다** — 이미 4 방식에 맞춰져 있다.

**작업 순서 제안**
1. `details` 응답 형태를 읽는 프론트 코드가 있는지 먼저 확인 → 없으면 순수 내부 변경
2. `errorHandler.ts`의 400 응답을 고정하는 테스트를 먼저 쓴다(현재 형태로)
3. zod 4 올리고 `z.flattenError` 또는 `z.treeifyError`로 교체, 테스트가 같은 형태를 내는지 확인

---

## 3. @sentry/node 8 → 10 (api)

**우선순위: 중하.** 표면이 좁아 위험은 낮지만 functions가 이미 10이라 두 벌을 유지하는 비용이 있다.

### 실제 사용 표면 — `api/src/lib/sentry.ts` 전부

```
:15  Sentry.init({ ... tracesSampleRate })
:41  Sentry.withScope((scope) => ...)
:43  Sentry.captureException(err)
:47  Sentry.captureException(err)
```

셋 다 8→10에서 유지되는 API다. **v9의 최대 breaking인 `Sentry.Handlers.*`(Express 미들웨어) 제거는 해당 없다** — 이 코드는 Handlers를 쓰지 않고 에러 핸들러에서 직접 `captureException`을 부른다.

확인이 필요한 것은 **초기화 시점**이다. v8부터 Sentry는 계측을 위해 다른 import보다 먼저 초기화되기를 요구한다. `api/src/index.ts`에서 `sentry.ts`가 언제 로드되는지 확인한 뒤 올린다.

---

## 4. firebase-admin 13 → 14 (functions)

**우선순위: 하 — 지금은 올릴 수 없다.**

### 방치가 아니라 제약이다

```
firebase-functions  ^6.0.0  (설치본 6.6.0)
  peerDependencies: { "firebase-admin": "^11.10.0 || ^12.0.0 || ^13.0.0" }
```

**`firebase-functions@6`이 `firebase-admin@14`를 peer로 받지 않는다.** functions가 13에 머문 것은 이 제약 때문이고, 강제로 올리면 peer 경고와 함께 런타임 불일치 위험을 진다.

- 설치 실측: functions `firebase-admin@13.10.0`, api `firebase-admin@14.3.0`
- `functions/package.json` `engines.node = "22"` — 버전 요구는 걸림돌이 아니다
- functions가 쓰는 표면: `firebase-admin/app` · `auth` · `firestore` · `remote-config` · `storage`

**선행 조건: `firebase-functions`를 7로 올리는 것.** 그것이 별도의 더 큰 작업이므로 이 스큐는 **의도적으로 남긴다.** api와 functions는 별도 런타임·별도 프로세스라 버전이 달라도 서로 간섭하지 않는다.

---

## 요약 — 권장 순서

| 순서 | 대상 | 접점 | 비고 |
|---|---|---|---|
| 1 | **zod 3 → 4 (api)** | 1곳 (`errorHandler.ts:34`) | 가장 값싸고 스큐 해소 효과 큼 |
| 2 | **@sentry/node 8 → 10 (api)** | 3개 호출, 초기화 시점만 확인 | functions와 버전 통일 |
| 3 | **Prisma 5 → 6 (api)** | `$extends` 1곳, 영향 범위는 넓음 | 통합 테스트가 방어. 7은 그 뒤 별도 |
| — | firebase-admin 13 → 14 (functions) | — | **보류.** `firebase-functions@7` 선행 필요 |

**셋 다 독립적이다.** 한 PR에 묶지 않는다 — 깨졌을 때 무엇이 원인인지 가르기 위해서다.

## 이 조사에서 하지 않은 것

- 어떤 패키지도 설치·업그레이드하지 않았다. `package.json`·`package-lock.json` 무변경.
- 실제 업그레이드 후의 타입 에러 전수는 확인하지 않았다 — 올려 봐야 나온다. 위 목록은 **문서화된 breaking과 코드의 교집합**이다.
- moderate 49건의 개별 내역은 보지 않았다. 게이트가 통과 중이고 critical·high가 0이라 이번 라운드 범위 밖으로 뒀다.

---

## 5. 실행 결과 — 3차 라운드 W1 (2026-09-12)

이 조사는 **읽기 전용**이었고 "올려 봐야 나온다"를 명시했다. 실제로 올려 본 결과를 여기 덧붙인다.
위 1~4절은 조사 시점의 기록이므로 고치지 않는다.

| 패키지 | 결과 | PR |
|---|---|---|
| zod 3 → 4 (api) | **올림** | [#137](https://github.com/dreamworker0/performance-management/pull/137) |
| firebase-admin 13 → 14 (functions) | **올림** | [#140](https://github.com/dreamworker0/performance-management/pull/140) |
| vitest 4 → 5 (root·api) | **올림** | [#142](https://github.com/dreamworker0/performance-management/pull/142) |
| TypeScript 6 → 7 (root·api·functions) | **보류** | — |

### 조사와 달랐던 것

**zod (§2) — 접점이 한 곳이 아니라 세 종류였다.** §2는 `errorHandler.ts:34`의 `err.flatten()` 한 곳을 접점으로 지목했는데, dependabot PR의 유일한 테스트 실패를 실제로 일으킨 것은 그것이 아니었다.

| 깨진 것 | 곳 | 조치 |
|---|---:|---|
| `z.record`가 열거형 키를 **전수 필수**로 요구 (zod 3은 부분 객체 허용) | 5 (`usersPermissionRoutes.ts`) | `z.partialRecord` |
| 단일 인자 `z.record(value)`가 타입에서 제거 (`TS2554`) | 5 (`clients.ts`·`performanceRecords.ts`) | `z.record(z.string(), …)` |
| `err.flatten()` → 최상위 `flattenError` | 1 (`errorHandler.ts`) | §2가 지목한 그곳 |

`flatten`의 **반환 구조는 동일**해 프론트(`src/lib/api/clients.ts`의 `withValidationDetail`)와의 계약은 유지됐다. 다만 zod 기본 에러 **문구**는 바뀐다(예: `String must contain at most 50 character(s)` → `Too big: expected string to have <=50 characters`).

**firebase-admin (§4) — "firebase-functions@7 선행 필요"는 맞았지만 7이면 되는 게 아니었다.** peer가 `firebase-admin ^14`를 받는 것은 **7.3.0부터**다(7.0.0~7.2.5는 여전히 `^13`). 게다가 매듭이 둘 더 있었다.

- `firebase-functions-test@3.5.0`(최신)의 peer도 `^13`까지 — 미사용 devDependency라 제거로 해결
- ff7이 express 5를 써서 `@types/express` 4.17과 타입 충돌(TS2883 ×3, TS2345 ×1)
- admin 14가 `jose@6`(순수 ESM)을 끌어온다. 13은 `jose@4.15.9`(CJS·ESM 듀얼)였다. Jest 30은 Node 24.9 미만에서 `require(esm)`을 하지 않아 jest 스텁이 필요했다

---

### TypeScript 6 → 7 — 보류. 코드가 아니라 생태계가 막는다

**코드는 준비돼 있다.** 세 워크스페이스를 TypeScript 7.0.2로 컴파일한 결과 **오류 0건**이다.

```
$ npx -p typescript@7.0.2 tsc --version
Version 7.0.2

$ npx -p typescript@7.0.2 tsc --noEmit -p tsconfig.json           # root      → 출력 없음
$ cd api       && npx -p typescript@7.0.2 tsc --noEmit -p tsconfig.json   # api       → 출력 없음
$ cd functions && npx -p typescript@7.0.2 tsc --noEmit -p tsconfig.json   # functions → 출력 없음
```

(컴파일러가 실제로 7이었는지는 일부러 틀린 코드로 확인했다 — `const x: number = "문자열"` 에 `TS2322`가 나온다.)

**막는 것은 peer 범위다.** 설치조차 되지 않는다.

| 워크스페이스 | 막는 패키지 | peer `typescript` | 최신 버전에서도? |
|---|---|---|---|
| **root** | `typescript-eslint` 외 `@typescript-eslint/*` 7개 | `>=4.8.4 <6.1.0` | **그렇다** (8.70.0 동일) |
| **functions** | `ts-jest` | `>=4.3 <7` | **그렇다** (29.4.12 동일) |
| api | (없음) | — | 단독으로는 올릴 수 있다 |

dependabot [#129](https://github.com/dreamworker0/performance-management/pull/129)의 CI 실패 원문:

```
npm error While resolving: typescript-eslint@8.68.0
npm error Found: typescript@7.0.2
npm error Could not resolve dependency:
npm error peer typescript@">=4.8.4 <6.1.0" from typescript-eslint@8.68.0
```

**셋 다 보류하는 이유.** api만 올릴 수는 있지만, 3차 라운드 계획이 "셋이 `^6.0.3`으로 일치하는 상태를 유지한다. 셋 중 하나라도 못 올리면 셋 다 보류한다"를 명시했다. 한 저장소에서 같은 컴파일러의 메이저가 갈리면 워크스페이스마다 타입 판정이 달라진다.

**재시도 조건 (둘 다 충족될 때).**

1. `typescript-eslint`가 `typescript@7`을 peer로 받는 버전을 낸다
2. `ts-jest`가 `typescript@7`을 peer로 받는 버전을 낸다 (또는 functions가 jest를 떠난다)

그때 다시 할 일은 `package.json` 세 곳의 `^6.0.3`을 `^7.x`로 바꾸고 위 컴파일을 한 번 더 돌리는 것뿐이다 — 코드 수정은 지금 기준 필요 없다.

**확인 방법.**

```
npm view typescript-eslint peerDependencies.typescript
npm view ts-jest peerDependencies.typescript
```

둘 다 상한이 `7` 이상으로 올라가면 재시도할 때다.

---

## 6. 실행 결과 — Prisma 5.22 → 6 (2026-09-12)

§1의 작업 순서대로 했다. **`@prisma/client`·`prisma` 6.19.3.** 스키마·마이그레이션 변경 없음.

### 조사대로였던 것

- **암시적 m:n 0건 · Node 최소 버전 충족** — 예상대로 둘 다 걸리지 않았다.
- **타입 파손 0건** — `prisma generate` 뒤 `npx tsc --noEmit` 무오류. 단위 테스트 729건 무수정 통과.
- **스키마에 `Bytes` 필드 없음** — 6의 `Buffer` → `Uint8Array` 변경이 닿지 않는다.
- **`previewFeatures` 없음** — 프리뷰 플래그 정리에 영향 없음.

### 조사와 달랐던 것 — 보안 게이트가 먼저 막는다

6으로 올리자 **High 취약점이 0건에서 3건으로 늘었다.** `npm run audit`은 High에서 게이트를 실패시키므로 CI가 막는다.

```
prisma → @prisma/config → deepmerge-ts@7.1.5
GHSA-ggr8-5vv4-36mx (stack exhaustion, deepmerge-ts <8.0.0)
```

**7·8로 올려도 해결되지 않는다** — 권고의 영향 범위가 `6.13.0-dev.1 - 8.1.0-dev.4`라 현재 나온 Prisma 전 라인이 포함된다. `@prisma/config`가 `deepmerge-ts@7.1.5`를 고정하고 있고, 수정본은 8.0.0부터다.

`api/package.json`의 `overrides`에 `"deepmerge-ts": "^8.0.2"`를 더해 해소했다(`fast-uri`·`js-yaml`과 같은 방식). 메이저를 건너뛰는 override라 CLI가 실제로 도는지 확인했다 — `prisma validate`·`prisma generate` 둘 다 정상, High 0건으로 복귀.

`prisma`는 devDependency(CLI 전용)이고 런타임 `@prisma/client`는 이 사슬에 없다. 그래도 게이트가 dev·prod를 가리지 않으므로 해소가 필요했다.

### §1이 물었던 것 — prisma#25479 우회는 걷어낼 수 없다

`api/src/lib/prisma.ts`가 result 확장 대신 결과 후처리로 복호화하는 근거였던 이슈는 **2026-09-12 현재도 열려 있다**(`bug/2-confirmed`).

```
gh api repos/prisma/prisma/issues/25479 --jq '{state, closed_at}'
{"closed_at":null,"state":"open"}
```

우회를 그대로 둔다. 6에서의 부수적 이득은 없었다.

### 다음 — 7로 갈 때

레지스트리의 `latest` 태그가 `8.0.0-rc.13`(프리릴리스)을 가리키고 있고, 마지막 안정판은 `prev` 태그의 **7.10.0**이다. 7은 이 문서 §1의 "6이 안정된 뒤 별도로" 방침대로 별도 웨이브로 다룬다. 그때도 `deepmerge-ts` override는 유지해야 한다(위 범위가 8.1.0-dev.4까지다).

### 검증하지 못한 것

`$extends`(soft delete 자동 주입 + PII 투명 암·복호화)의 통합 테스트는 PostgreSQL이 필요해 로컬에서 돌리지 못했다. CI의 API 잡이 `postgres:16` 컨테이너를 붙여 실행하므로 **거기서 확인한다** — 이 업그레이드에서 회귀 영향이 가장 넓은 지점이다.

---

## 7. 실행 결과 — Prisma 6 → 7 시도 (2026-09-12, 중단)

6 배포를 먼저 확인하기로 하고 **중단했다.** 작업분은 브랜치 `chore/prisma-7`에 있었으나 푸시하지 않은 채 삭제했다 — 커밋 `c579336593340a9a2391155dd1173b386f221cde`로 되살릴 수 있다(도달 불가 객체라 `git gc` 전까지, 기본 90일).

**끝까지 가지 않았다.** 타입 체크·테스트·CI 중 무엇도 이 조합으로 통과시킨 적이 없다. 아래는 "7로 가려면 무엇을 건드려야 하는가"의 목록이지 검증 결과가 아니다.

시도한 조합: `@prisma/client`·`prisma` `^7.10.0`, `@prisma/adapter-pg` `^7.10.0`, `dotenv` `^17.4.2`(devDep 신규).

### 접점 1 — `prisma.config.ts`가 새로 필요하다

7부터 **스키마에 `datasource.url`을 둘 수 없다.** 마이그레이션·스튜디오 등 CLI가 쓰는 접속 정보가 `api/prisma.config.ts`로 옮겨간다. 런타임은 이 파일을 읽지 않는다 — 애플리케이션 접속은 어댑터가 맡는다.

```ts
import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'tsx src/lib/seed.ts' },
  datasource: { url: env('DATABASE_URL') },
});
```

`dotenv/config`를 명시적으로 부르는 이유: **7부터 Prisma가 `.env`를 자동으로 읽지 않는다.** 없으면 로컬 `prisma migrate dev`가 `DATABASE_URL`을 못 찾는다. (런타임은 별개다 — `api/src/index.ts`가 예전부터 `.env`를 직접 파싱한다.)

### 접점 2 — 생성기가 바뀌고, ESM이라 옵션 두 개가 더 필요하다

`prisma-client-js`가 폐기되고 `prisma-client`로 바뀐다. **`output`이 필수**이고, 코드가 `@prisma/client`가 아니라 그 경로를 import한다.

```prisma
generator client {
  provider            = "prisma-client"
  output              = "../src/generated/prisma"
  moduleFormat        = "esm"
  importFileExtension = "js"
}

datasource db {
  provider = "postgresql"   // url 없음
}
```

뒤의 두 옵션이 이 저장소에 특유한 부분이다. 런타임이 Node ESM이라 생성물의 상대 import에도 확장자가 붙어야 `node dist/index.js`에서 `ERR_MODULE_NOT_FOUND`가 나지 않는다.

`.gitignore`에 `api/src/generated/`를 더해야 한다(`prisma generate` 산출물).

### 접점 3 — import 경로가 10개 파일에서 바뀐다

`@prisma/client` → `../generated/prisma/client.js`. 값(`AuditAction`)과 타입(`Prisma`, `Category`) 양쪽 다. 대상: `lib/prisma.ts`, `middleware/auth.ts`, `middleware/errorHandler.ts`, `routes/exports.ts`, `services/{auditLog,categoryBulk,categoryPolicy,clientProfile,userPermission}Service.ts`, `__tests__/errorHandler.test.ts`.

### 접점 4 — 커넥션 풀의 주인이 바뀐다 (측정하지 않았다)

6까지는 Prisma 엔진이 풀을 들고 있었고 기본 크기가 문서상 `물리 CPU × 2 + 1`이다. Cloud Run 1 vCPU면 3이다. 7의 드라이버 어댑터는 `pg`의 기본값(문서상 `max: 10`)을 쓴다. **그대로 두면 인스턴스당 연결이 3에서 10으로 늘어난다** — Cloud Run이 스케일아웃하면 Neon 쪽 연결 한도를 그만큼 빨리 먹는다.

브랜치에서는 이전 동작을 유지하는 쪽으로 명시해 뒀다.

```ts
const POOL_MAX = Number(process.env.DATABASE_POOL_MAX ?? 3);
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, max: POOL_MAX });
return new PrismaClient({ adapter, log: ... }).$extends({ ... });
```

**다만 어느 값도 실측하지 않았다.** 바꿀 때 볼 것은 성능이 아니라 한도다 — `Cloud Run 인스턴스 수 × max`가 Neon 프로젝트 연결 한도 아래인가.

### 막은 것 — `orgIsolation.test.ts`가 생성 코드를 스캔한다

`api/src/__tests__/orgIsolation.test.ts`의 `collectSourceFiles`는 `api/src`를 재귀로 훑으면서 `__tests__`와 `node_modules`만 건너뛰고, `.d.ts`가 아닌 `.ts`를 전부 모은다.

```ts
if (entry === '__tests__' || entry === 'node_modules') continue;
```

생성 클라이언트가 `api/src/generated/prisma/`에 떨어지므로 **그 안의 `.ts`가 전부 검사 대상이 된다.** 절대 규칙 1을 지키는 정적 검사가 자기 코드가 아닌 것을 보게 된다.

푸는 방법은 둘이다. ① `output`을 `api/src` 밖으로 뺀다(그러면 import 경로가 `../../generated/...`가 되고 `tsconfig`의 `rootDir`·빌드 산출물 경로를 같이 봐야 한다). ② 저 walker에 예외를 더한다. **어느 쪽도 시도하지 않았다** — 이 지점에서 멈췄다.

### 확인이 필요한 채로 남은 것

`api/package.json`의 `overrides`에 `"mysql2": "^3.24.4"`가 들어가 있다. 7이 드라이버 어댑터 계열을 끌어오면서 `npm run audit` 게이트에 걸린 것으로 보이는데 **근거 로그를 남기지 않았다.** 다시 시도할 때 먼저 확인할 것. (§6의 `deepmerge-ts` override는 그대로 유지해야 한다 — 권고 범위가 `8.1.0-dev.4`까지다.)

### 다시 시도한다면

§6의 "다음 — 7로 갈 때"가 말한 별도 웨이브 방침은 유효하다. 순서는 **막은 것(생성 코드 스캔)을 먼저 풀고**, 그다음 접점 1~3을 한 커밋으로 올린 뒤, 접점 4는 배포 전에 한도 계산을 따로 한다. 레지스트리 상태도 다시 본다 — 이 시점의 `latest`는 `8.0.0-rc.13`(프리릴리스)이고 마지막 안정판이 `prev` 태그의 7.10.0이었다.
