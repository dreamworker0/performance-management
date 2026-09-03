# DB 통합 테스트

이 폴더의 테스트는 **실제 PostgreSQL에 연결**해서 스키마 계층의 안전장치를 검증한다.

## 왜 필요한가

이 프로젝트의 안전성은 상당 부분 DB 계층에 있다.

- `(organizationId, id)` 복합 테넌트 외래키 — 타 기관 참조를 DB가 거부
- 유형별 부분 UNIQUE 인덱스 — 실적 중복 방지
- `perf_type_fields_check` CHECK 제약 — 유형별 필수 필드
- `lib/prisma.ts` 확장 — soft delete 자동 제외, PII 투명 암·복호화

`src/__tests__/*.routes.test.ts`는 전부 `vi.mock('../lib/prisma.js')`로 Prisma를 대체하므로
위 항목은 **한 줄도 실행되지 않는다.** 실제로 그 틈으로 버그가 통과한 적이 있다
(삭제한 실적을 재입력하면 409 — `20260822000000_perf_unique_exclude_soft_deleted`).

## 실행 방법

`TEST_DATABASE_URL`이 없으면 **전부 skip된다.** 로컬 기본 실행을 막지 않는다.

### CI

`.github/workflows/ci.yml`의 `api` 잡이 `postgres:16` service container를 띄우고
`TEST_DATABASE_URL`을 거기에 물린다. Neon 시크릿이 필요 없어 PR 런에서도 그대로 돈다.

- 마이그레이션 25개가 **빈 DB에 순서대로** 적용되는지도 여기서 검증된다.
- PII 확장 검증이 no-op으로 넘어가지 않도록 런마다 임시 `PII_ENCRYPTION_KEY`를 만든다.
- 배선이 끊겨 전부 skip되면 조용히 초록이 되므로, 전용 스텝이 skip을 실패로 처리한다.

```bash
# Neon 테스트 브랜치를 하나 만들어 쓴다 (운영 DB를 절대 쓰지 말 것)
export TEST_DATABASE_URL="postgresql://...@...neon.tech/neondb?sslmode=require"

# 스키마 적용 (테스트 DB에 마이그레이션)
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy

# 통합 테스트만 실행
npx vitest run src/__tests__/integration
```

## 규칙

- 각 테스트는 자기가 만든 데이터를 `afterAll`에서 지운다. 테스트 간 순서 의존 금지.
- 픽스처 ID는 `it-` 접두사를 쓴다 — 사고로 운영 DB에 붙었을 때 식별·정리가 쉽도록.
- `TEST_DATABASE_URL`이 운영 DB를 가리키지 않는지 `setup.ts`가 확인한다.
