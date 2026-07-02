---
name: add-zod-validation
description: Zod를 이용한 런타임 입력 검증 스키마 작성 및 타입 추론 패턴. Cloud Run API 라우트 입력 검증(zod v3)과 클라이언트 폼/응답 검증(zod v4)에 적용.
---

# Zod Schema Validation Guide

외부 입력(폼 값, 요청 본문, 레거시 Firestore 응답)을 신뢰하기 전에 `as unknown as Type` 단언 대신 **Zod**로 런타임 검증한다. 타입 단언이 숨기는 런타임 오류를 실제로 막는다.

## 0. ⚠️ 버전 주의 — 루트와 api는 Zod 메이저가 다르다

| 위치 | Zod 버전 | 확인 |
|---|---|---|
| 프론트엔드 (루트 `package.json`) | **v4** (`^4.4.3`) | 클라이언트 폼·응답 검증 |
| Cloud Run API (`api/package.json`) | **v3** (`^3.24.0`) | 라우트 입력 검증 |

두 코드베이스를 오가며 스키마를 복붙할 때 v3↔v4 차이가 문제 된다:
- `z.record(...)` — **v3는 값 타입 1개**(`z.record(z.string())`), **v4는 키·값 2개**(`z.record(z.string(), z.string())`).
- 에러 접근 — v3/v4 모두 `err.issues` 사용 권장. (`.format()`/`.flatten()`은 버전별 형태가 조금 다름)
- 그 외 `z.object`, `z.string().trim().min().max()`, `z.enum([...])`, `.optional()`, `.nullable()`, `z.infer` 는 양쪽 동일.

## 1. 목적
- 런타임 에러 방지 (예상치 못한 구조·누락된 필수 필드 차단)
- 타입 단언(`as`) 제거로 타입 안전성 향상
- 폼 검증(Form Validation)을 선언적으로 구성

## 2. 컨벤션
- **API 라우트**: 스키마는 **라우트 파일 상단에 인라인**으로 둔다 (별도 `schemas/` 폴더 아님). 실제 예시 [api/src/routes/clients.ts](../../../api/src/routes/clients.ts) 참고 — `ClientCreateSchema`, `ProfileSchema` 등이 핸들러 바로 위에 선언돼 있다.
- **클라이언트**: 폼 근처(컴포넌트/훅) 또는 도메인 타입 파일(`src/types/`)에 둔다.
- **네이밍**: 스키마 변수 `[Name]Schema` (예: `ClientCreateSchema`, `PerformanceRecordSchema`), 추론 타입 `[Name]` (예: `type ClientCreateInput = z.infer<typeof ClientCreateSchema>`).

## 3. API 라우트 입력 검증 (api/, zod v3)
Cloud Run 라우트에서 `req.body`를 신뢰하기 전에 `parse`한다. `ZodError`는 [errorHandler](../../../api/src/middleware/errorHandler.ts)가 자동으로 400으로 변환하므로 라우트에서 따로 잡지 않아도 된다.

```typescript
import { z } from 'zod';

// 실적 생성 입력 (5유형 통합 PerformanceRecord)
const CreateRecordSchema = z.object({
  categoryId: z.string().min(1, '사업(카테고리)은 필수입니다.'),
  recordType: z.enum(['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF']),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다.'),
  clientId: z.string().optional(),        // INDIVIDUAL/ATTENDANCE
  partnerId: z.string().optional(),       // PARTNER
  headCount: z.number().int().min(0).optional(),
  note: z.string().trim().max(500).optional(),
});
type CreateRecordInput = z.infer<typeof CreateRecordSchema>;

router.post('/', async (req, res, next) => {
  try {
    const input = CreateRecordSchema.parse(req.body); // 실패 시 ZodError → errorHandler가 400
    // ... organizationId 격리 하에 prisma.performanceRecord.create(...)
  } catch (err) { next(err); }
});
```

전체 라우트 작성 절차(권한 게이트·organizationId 격리·routes/index.ts 등록·테스트)는 [add-api-route 스킬](../add-api-route/SKILL.md) 참고.

## 4. 클라이언트 폼 입력 검증 (src/, zod v4)
API로 보내기 전 폼 값을 `safeParse`로 검증한다. **현재 이 프로젝트는 react-hook-form을 도입하지 않았다** — `@hookform/resolvers` 없이 직접 `safeParse`하고 에러를 `react-hot-toast`로 노출한다.

```typescript
import { z } from 'zod';
import toast from 'react-hot-toast';
import { createClient } from '../lib/api/clients';

const ClientFormSchema = z.object({
  name: z.string().trim().min(1, '이름을 입력하세요.').max(50),
  clientNumber: z.string().trim().max(20).optional(), // 비우면 서버가 자동 생성
});

async function handleSubmit(raw: unknown) {
  const parsed = ClientFormSchema.safeParse(raw);
  if (!parsed.success) {
    toast.error(parsed.error.issues[0]?.message ?? '입력값을 확인하세요.');
    return;
  }
  await createClient(parsed.data); // 검증된 값만 API로 전송 (src/lib/api/ 경유)
}
```

## 5. 레거시 Firestore 응답 검증 (선택)
레거시 도메인(급식일지·기관 신청 등)을 [src/lib/firestore/](../../../src/lib/firestore) 모듈에서 읽을 때 형태가 불안정하면 `safeParse`로 방어할 수 있다.
> **신규 도메인(실적·이용자·사업)은 Firestore에서 읽지 않는다** (CLAUDE.md 절대 규칙 #7). 신규 도메인 검증은 §3의 API 라우트 경계에서 한다.

## 6. 단계적 도입 지침
- 한 번에 전부 바꾸지 말고, **새 필드를 추가하거나 중요한 입력 경로(실적 저장, 이용자 등록·수정, 대량 업로드)를 손댈 때** 우선 도입한다.
- API 라우트는 입력 검증이 **필수**다 (add-api-route 체크리스트 항목).
