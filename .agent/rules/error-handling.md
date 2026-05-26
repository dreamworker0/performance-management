# 글로벌 룰: 에러 핸들링 및 로깅 의무화

이 규칙은 **사회복지관 실적관리(performance-management)** 프로젝트에서 코드를 작성·수정할 때 반드시 준수한다. 프론트엔드(React), Cloud Run API(Express), Cloud Functions(레거시) 세 런타임 모두에 적용된다.

## 1. 목적

조용히 실패하는 예외(Silent Failure)를 방지하고, Sentry로 일관되게 기록한다. 다양한 모바일 OS·인앱 브라우저·서버 환경에서 동작하므로 예외 관리가 필수적이다.

## 2. 공통 원칙

- **빈 catch 블록 금지** — `console.error`만 남기는 것도 안 됨. Sentry 또는 사용자 피드백이 함께 있어야 한다.
- **`catch (err: any)` 금지** — TypeScript는 catch 변수를 `unknown`으로 추론한다. `err: any`는 ESLint(`no-explicit-any`)가 차단.
- **`err.message` 접근 시 가드** — `err instanceof Error ? err.message : 'fallback'` 패턴을 쓴다.
- **사용자 메시지는 `react-hot-toast`** — 프론트엔드에서 `alert()` 금지.
- **컨텍스트 포함** — Sentry 전송 시 user ID, organizationId, 페이로드, 발생 위치를 같이 넣는다.

## 3. 프론트엔드 (React) 패턴

`captureError` 헬퍼는 [src/lib/sentry.ts](../../src/lib/sentry.ts)의 `beforeSend` 노이즈 필터를 거치므로 직접 `@sentry/react`를 부르지 말고 헬퍼를 쓴다.

```ts
import toast from 'react-hot-toast';
import { captureError } from '../lib/sentry';

try {
  await someAsyncFunction(payload);
} catch (err) {
  captureError(err, { context: 'MyComponent.handleSubmit', payload });
  toast.error(err instanceof Error ? err.message : '저장에 실패했습니다.');
}
```

### ApiError narrowing (HTTP 응답 코드별 분기 필요할 때)

[src/lib/api/client.ts](../../src/lib/api/client.ts)의 `ApiError`는 `status`, `body`를 갖는다. `instanceof`로 좁힌다:

```ts
import { ApiError } from '../lib/api';

try {
  await getDistrictByAddress(address);
} catch (err) {
  const apiErr = err instanceof ApiError ? err : null;
  if (apiErr?.status === 503) {
    toast.error(apiErr.message || '서비스가 일시 비활성화되었습니다.');
    return;
  }
  captureError(err, { context: 'lookup', address });
}
```

## 4. Cloud Run API (Express) 패턴

### 4.1 errorHandler 위임

라우트 핸들러는 외부 라이브러리 에러(Prisma, Zod 등)를 `next(err)`로 [errorHandler](../../api/src/middleware/errorHandler.ts)에 위임한다. errorHandler가:
- `ZodError` → 400 + `details` 응답
- 5xx → 자동 Sentry 전송 (`captureApiError`)

```ts
router.post('/', async (req, res, next) => {
  try {
    const data = MySchema.parse(req.body);
    const created = await prisma.client.create({ data });
    res.status(201).json(created);
  } catch (err) {
    next(err);  // ZodError·Prisma 에러 모두 errorHandler가 처리
  }
});
```

### 4.2 라우터 내부에서 의도적 4xx → `throw {status, message}` + isHttpError

`assertCategoryAccess` 같은 헬퍼가 권한·존재 검증 실패를 알리는 표준 방식:

```ts
async function assertCategoryAccess(r: AuthenticatedRequest, categoryId: string) {
  const cat = await prisma.category.findUnique({ where: { id: categoryId } });
  if (!cat || cat.organizationId !== r.organizationId) {
    throw { status: 404, message: '사업을 찾을 수 없습니다.' };
  }
  // ...
}

router.get('/', async (req, res, next) => {
  try {
    await assertCategoryAccess(r, categoryId);
    // ...
  } catch (err) {
    if (isHttpError(err)) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    next(err);  // 그 외(Prisma 등)는 errorHandler로
  }
});
```

`isHttpError` 가드 위치: [api/src/lib/httpError.ts](../../api/src/lib/httpError.ts).

### 4.3 Prisma unique violation (P2002) → 409 + 한국어 메시지

```ts
} catch (err) {
  if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
    res.status(409).json({ error: '같은 이용자 번호가 이미 있습니다.' });
    return;
  }
  next(err);
}
```

### 4.4 Sentry는 자동 — 라우트에서 직접 부르지 않는다

errorHandler가 5xx를 자동 캡처하므로 라우트에서 `captureApiError`를 직접 부를 일은 거의 없다. 예외: **에러를 삼키되 기록만 남기고 싶을 때** (예: 카카오 행정동 자동 조회 실패는 사용자 흐름을 막지 않음 → `captureApiError` 후 계속 진행).

### 4.5 환경변수

`SENTRY_DSN_API`가 설정되지 않으면 [api/src/lib/sentry.ts](../../api/src/lib/sentry.ts)는 no-op으로 동작 — 로컬·테스트 환경 영향 없음. 운영 등록 절차는 [OPERATIONS.md §5.1](../../OPERATIONS.md#L135) 참고.

## 5. Cloud Functions (레거시) 패턴

[functions/src/sentry.ts](../../functions/src/sentry.ts)는 `@sentry/node`를 쓴다. 패턴은 API와 유사하지만 errorHandler가 없으므로 함수 본문에서 직접 캡처:

```ts
import * as Sentry from '@sentry/node';

export const myFunction = onCall(async (req) => {
  try {
    return await doWork(req.data);
  } catch (err) {
    Sentry.withScope((scope) => {
      scope.setUser({ id: req.auth?.uid });
      scope.setExtra('data', req.data);
      Sentry.captureException(err);
    });
    throw new HttpsError('internal', '처리 중 오류가 발생했습니다.');
  }
});
```

## 6. 노이즈 필터링

- 프론트 필터: [src/lib/sentry.ts](../../src/lib/sentry.ts)의 `beforeSend` + `ignoreErrors`. 신규 노이즈는 여기에만 추가.
- API 필터: [api/src/lib/sentry.ts](../../api/src/lib/sentry.ts)의 `beforeSend`. ZodError는 이미 제외됨.
- 자동 발동 스킬: `sentry-noise-filter` (`/sentry-noise-filter` 명령)

## 7. 에이전트 체크리스트

코드 수정 시 다음이 빠져있으면 자동 보강하거나 사용자에게 확인:

- [ ] `catch (err: any)` 사용 여부 → `catch (err)` + narrow로 교체
- [ ] 빈 catch → Sentry 캡처 + 사용자 피드백 추가
- [ ] 라우터 헬퍼에서 throw → `{status, message}` 형태 + `isHttpError` 처리 유무
- [ ] 새 Cloud Run 라우트 → 외부 에러는 `next(err)` 위임
- [ ] 사용자 메시지에 `alert()` 사용 → `toast.error()` 교체
