---
description: 이용자 개인정보(연락처·주소) 자동 암호화 시스템 — 모르고 건드리면 데이터 사고가 나는 규칙
triggers:
  - "ClientProfile, phone, address 필드를 다루는 코드를 작성·수정할 때"
  - "$queryRaw / $executeRaw 로 client_profiles 테이블을 조회할 때"
  - "새 개인정보(PII) 필드를 스키마에 추가할 때"
  - "DB 백업·복구, 데이터 마이그레이션 스크립트를 작성할 때"
---

# 🔐 이용자 개인정보 암호화 규칙

`ClientProfile.phone` / `ClientProfile.address`는 **AES-256-GCM 암호문**(`enc:v1:` 접두사)으로 저장된다 (2026-06-12 도입). 구현은 [api/src/lib/pii.ts](../../api/src/lib/pii.ts) + [api/src/lib/prisma.ts](../../api/src/lib/prisma.ts)의 Prisma `$allOperations` 확장.

## 1. 평소에는 신경 쓸 필요 없다 (투명 동작)

- **쓰기**: `prisma.clientProfile.create/update/upsert/...`와 `prisma.client.*`의 중첩 profile 쓰기는 확장이 자동 암호화한다.
- **읽기**: 쿼리 결과 트리를 순회하며 `enc:v1:` 문자열을 자동 복호화한다 — `include`/`select` 중첩 깊이와 무관.
- 라우트·서비스 코드는 평문을 다루는 것처럼 작성하면 된다.

## 2. 예외 — 반드시 알아야 깨지지 않는 것

| 상황 | 동작 | 대응 |
|---|---|---|
| `$queryRaw` / `$executeRaw` | 확장을 **타지 않는다** — 암호문 그대로 읽고, 쓰면 평문 저장됨 | raw로 PII를 읽을 땐 `decryptPII()` 직접 호출, 쓰기는 raw 금지 |
| DB에서 phone/address로 `where` 등치·LIKE 검색 | 암호문이라 **매칭 불가** (랜덤 IV라 같은 평문도 매번 다른 암호문) | 연락처는 검색 표식 `phoneHash`·`phoneLast4Hash`로 찾는다(`api/src/lib/phoneSearchIndex.ts`, 쓰기 때 Prisma 확장이 자동으로 채움). 주소는 JS단 비교(복호화 후) |
| pg_dump 백업 | 암호문 그대로 덤프됨 | 복구에 `PII_ENCRYPTION_KEY` 필수 — 키 없으면 백업도 무용지물 |
| `birthDate` | **의도적으로 평문** — 중복 이용자 탐지의 DB 필터와 연령 통계가 의존 | 암호화 대상에 넣지 말 것 |

## 3. 새 PII 필드 추가 절차

1. `api/prisma/schema.prisma`: 컬럼은 **TEXT**(`String?`, `@db.VarChar` 금지 — 암호문이 평문보다 길다)
2. [api/src/lib/pii.ts](../../api/src/lib/pii.ts)의 `PROFILE_PII_FIELDS`에 필드명 추가 (ClientProfile 외 모델이면 prisma.ts 확장에 모델 분기 추가)
3. 기존 평문 백필: [api/scripts/encrypt-client-pii.ts](../../api/scripts/encrypt-client-pii.ts) 패턴 참고 (재실행 안전하게)
4. 단위 테스트: [api/src/__tests__/pii.test.ts](../../api/src/__tests__/pii.test.ts)에 케이스 추가

## 4. 키 관리

- `PII_ENCRYPTION_KEY` (base64 32바이트): 원본은 **Secret Manager**, 로컬은 `api/.env`. **분실 시 모든 암호문 복구 불가.**
- 키 미설정 환경(CI·단위 테스트)에서는 암·복호화가 no-op으로 평문 통과한다 — 테스트가 그냥 도는 이유.
- 키 회전은 현재 미지원 (v1 단일 키). 회전 도입 시 `enc:v2:` 접두사로 신버전 병행 설계.
