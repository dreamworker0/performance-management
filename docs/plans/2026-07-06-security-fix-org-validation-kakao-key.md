# 보안 수정 계획 — 실적 org 검증 구멍 · 주소조회 Kakao 키 노출

- 작성일: 2026-07-06
- 범위: Cloud Run API(`api/`) 2건. 프론트 변경 없음.
- 방식: **테스트 먼저**(재현 테스트 → 수정 → 통과). CLAUDE.md 작업 정책 준수.
- 실행 위치: `cd api && npx vitest run` (루트 vitest와 별개)

---

## 이슈 1 — 실적 등록이 clientId/partnerId/participantUserId의 기관 소속을 검증하지 않음 (HIGH)

### 근거
- [performanceRecordService.ts:182](../../api/src/services/performanceRecordService.ts#L182) `createPerformanceRecordSingle`
  - `assertValidCategory(...)`로 **categoryId만** 기관 검증. `clientId`/`partnerId`/`participantUserId`는 검증 없이 그대로 `create`에 전달(:206-226).
- [performanceRecordService.ts:242](../../api/src/services/performanceRecordService.ts#L242) `createBulkAttendance`
  - `ATTENDANCE` 경로는 `programEnrollment`(org의 category에 묶임)로 간접 방어됨.
  - `STAFF` 경로는 `participantUserId`(:268)를 검증 없이 저장 → **방어 없음**.

### 영향
- 자기 기관 category + **타 기관의 clientId/participantUserId**를 위조 POST하면 저장됨(FK가 org-scoped가 아님).
- 이후 목록/CSV 조회 시 `include client { name, profile { … } }`로 **타 기관 이용자 PII가 복호화되어 노출**될 수 있음.
- 실현 난도: cuid라 ID 추측은 어려움. 그러나 `organizationId` 격리 절대 규칙(CLAUDE.md #1) 위반이라 반드시 봉합.

### 수정안 (counseling.ts:62-70 패턴 이식)
`create`/`createMany` **직전에** org-scoped 존재 검증을 추가:

| 필드 | 검증 대상 | 조건 | 실패 시 |
|---|---|---|---|
| `clientId` | `prisma.client` | `{ id, organizationId }` | 404 `이용자를 찾을 수 없습니다.` |
| `partnerId` | `prisma.partner` | `{ id, organizationId }` | 404 `단체를 찾을 수 없습니다.` |
| `participantUserId` | `prisma.user` | `{ id, organizationId }` | 404 `직원을 찾을 수 없습니다.` |

- 적용 위치 ①: `createPerformanceRecordSingle` — `assertValidCategory` 이후, `create` 이전. 세 필드 중 값이 있는 것만 검증.
- 적용 위치 ②: `createBulkAttendance` — `STAFF` 경로의 `participantUserId` 집합을 `findMany({ where: { id: { in: [...] }, organizationId } })`로 한 번에 검증하고, 소속 아닌 ID가 있으면 400/404. (N+1 회피 위해 batch 조회)
- 구현 중 확인: `User`/`Partner` 모델의 기관 필드명이 `organizationId`인지 `api/prisma/schema.prisma`에서 확정. soft-delete 모델이면 `deletedAt: null`도 where에 포함(Prisma 전역 확장 동작 재확인).
- 검증 헬퍼가 반복되면 `assertSameOrgEntity(...)` 형태로 서비스 상단에 사소하게 추출(선택).

### 테스트 (먼저 작성)
- 파일: 기존 [performanceRecords.routes.test.ts](../../api/src/__tests__/performanceRecords.routes.test.ts) 확장.
- 케이스:
  1. 타 기관 `clientId`로 `INDIVIDUAL` 단건 POST → **404** (수정 전엔 201로 실패해야 함 = 재현 성공).
  2. 타 기관 `participantUserId`로 `STAFF` 단건 POST → 404.
  3. 타 기관 `partnerId`로 `PARTNER` 단건 POST → 404.
  4. 타 기관 `participantUserId` 포함 `STAFF` 일괄(`createBulkAttendance`) → 해당 행 거부.
  5. 회귀: 같은 기관 정상 ID는 여전히 201/정상 카운트.
- 패턴 참고: [clients.routes.test.ts](../../api/src/__tests__/clients.routes.test.ts), [orgGuard.test.ts](../../api/src/__tests__/orgGuard.test.ts).

---

## 이슈 2 — 주소조회 에러 응답에 Kakao API 키 접두사·길이 노출 (HIGH)

### 근거
- [addressLookup.ts:53-58](../../api/src/routes/addressLookup.ts#L53) — `KakaoApiAuthError` 처리 시 HTTP 응답 본문에 `kakaoDetail`(Kakao 응답 원문), `keyLength`, `keyPrefix`(키 앞 8자)를 포함.

### 영향
- 인증된 모든 사용자가 503 응답으로 **비밀키 접두사·길이·외부 API 원문**을 받을 수 있음. 서버 로그(:50-52)만이 아니라 클라이언트 응답에까지 실림 → 정보 노출.

### 수정안
- :53-58 응답을 아래로 축소(민감 3필드 제거, 사용자용 메시지만 유지):
  ```ts
  res.status(503).json({
    error: 'Kakao API 키가 유효하지 않습니다. 키 발급·도메인 설정을 확인해주세요.',
  });
  ```
- 서버 콘솔 로그(:50-52)는 **그대로 유지**(운영 디버깅용, 클라이언트에 안 나감).

### 테스트 (먼저 작성)
- 파일: 신규 `api/src/__tests__/addressLookup.routes.test.ts`.
- `resolveAddressToAdminDong`을 `KakaoApiAuthError`를 던지도록 mock.
- 케이스:
  1. 응답 상태 503, body에 `keyPrefix`/`keyLength`/`kakaoDetail` **없음**(수정 전엔 있어서 실패 = 재현).
  2. body.error 사용자 메시지 존재.
- mock 패턴: 기존 테스트에서 `../lib/*` 모듈 mock 방식 확인 후 동일하게.

---

## 작업 순서

1. `ISSUE 2`(키 노출) 먼저 — 5분짜리, 리스크 낮음. 재현 테스트 → 3필드 제거 → 통과.
2. `ISSUE 1`(org 검증) — 재현 테스트 5케이스 → 단건/일괄 검증 추가 → 통과.
3. `cd api && npx vitest run` 전체 그린 확인 → `npm run type-check` → `npm run lint`.
4. 커밋 분리(Conventional Commits, 한국어):
   - `test: 실적 등록 교차기관 ID 거부·주소조회 키 미노출 재현 테스트`
   - `fix: 실적 등록 시 clientId/partnerId/participantUserId 기관 소속 검증 (org 격리)`
   - `fix: 주소조회 실패 응답에서 Kakao 키 접두사·길이 노출 제거`

## 완료 기준
- [ ] 이슈 1: 타 기관 client/partner/participant ID로 등록 시 404, 같은 기관은 정상.
- [ ] 이슈 2: Kakao 인증 실패 응답 body에 키 관련 필드 부재, 서버 로그는 유지.
- [ ] `api` vitest 전체 통과 + type-check + lint 통과.

## 배포 고려사항
- 순수 서버 로직 변경 → Cloud Run 재배포 필요([cloud-run-deploy] 스킬). 프론트/Functions 무관.
- 메모리 노트의 미배포 `form-data` HIGH 패치도 **같은 `gcloud run deploy` 타이밍에 함께 반영**하면 왕복 1회 절약.

## 범위 밖 (이번 계획 제외)
- `orgGuard` 전역 강제화(Prisma 확장 org 자동주입) — 별도 큰 작업.
- `imports /users` 비트랜잭션, `publicFeedbacks` Zod 검증 — 후속 백로그.
