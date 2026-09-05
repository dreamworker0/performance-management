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
