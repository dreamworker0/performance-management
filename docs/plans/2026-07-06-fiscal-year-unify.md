# 회계연도 계산 프론트/백엔드 불일치 수정 (KST 단일화)

- 작성일: 2026-07-06
- 범위: 프론트 `src/` + 백엔드 `api/` + `shared/`. DB 변경 없음.
- 방식: **테스트 먼저**(백엔드 경계값 재현 → 통일 → 통과).

## 버그 (확인됨)
- 프론트 [src/lib/fiscalYear.ts:4](../../src/lib/fiscalYear.ts#L4): `date.getFullYear()` — **로컬 TZ**
- 백엔드 [api/src/lib/fiscalYear.ts:3](../../api/src/lib/fiscalYear.ts#L3): `date.getUTCFullYear()` — **UTC**
- 프론트 주석은 *"백엔드와 동일 로직"*이라 주장하지만 실제로 다름. 이를 잡을 구조적 링크·테스트가 없어 조용히 드리프트됨.

### 영향
한국(UTC+9)에서 **매년 1월 1일 0~9시**, 그리고 UTC 서버 컨테이너에서:
- `currentFiscalYear()`(=`fiscalYearOf(new Date())`)가 프론트=KST연도, 백엔드=UTC연도로 **엇갈림**.
- 백엔드 [categories.ts:72](../../api/src/routes/categories.ts#L72) 기본 회계연도가 UTC라 KST 연초에 **직전 연도**로 계산 → 사업 트리·실적이 엉뚱한 회계연도에 매핑될 수 있음.

## 올바른 의미
이 앱은 한국 전용. 회계연도 = **KST(UTC+9, DST 없음) 달력연도**. 런타임 TZ와 무관해야 함.
구현: `new Date(date.getTime() + 9h).getUTCFullYear()`.
- 기존 date-string 호출부(`new Date(dateStr+'T00:00:00Z')`)는 그대로 정상 동작(연도 불변).
- 프론트 로컬-컴포넌트 테스트(`new Date(2026,0,1)`)도 KST/UTC 머신 양쪽에서 2026 유지.
- 오직 "현재 시각(now)" 케이스만 UTC→KST로 **교정**(= 이번 버그 픽스). 중간 일자는 변화 없음.

## 구조적 단일화 (drift 재발 방지 — faqData 패턴 그대로)
| 파일 | 역할 |
|---|---|
| `shared/fiscalYear.ts` | **정본** — KST 통일 로직 (fiscalYearOf/currentFiscalYear/fiscalYearLabel) |
| `src/lib/fiscalYear.ts` | 정본 **재-export 셈**(`export … from '../../shared/fiscalYear'`) |
| `api/src/lib/fiscalYear.ts` | sync 스크립트가 정본에서 **복사**(Docker 빌드용 커밋 사본) |
| `api/scripts/sync-faq.mjs` | faqData + **fiscalYear** 둘 다 동기화하도록 확장(파일 배열 루프) |

## 파일 변경
1. `shared/fiscalYear.ts` **신규** (정본, KST 로직 + 주석).
2. `src/lib/fiscalYear.ts` → 재-export 셈으로 축소.
3. `api/scripts/sync-faq.mjs` → 동기화 대상 배열화(faqData, fiscalYear).
4. `api/src/lib/fiscalYear.ts` → sync 재생성(정본과 동일해짐, 커밋).
5. `api/src/__tests__/fiscalYear.test.ts` **신규** — 경계값 재현·회귀.
6. `src/__tests__/lib/fiscalYear.test.ts` → KST 계약에 맞게 갱신.

## 테스트 (검증 기준)
**재현(백엔드, RED→GREEN)**: `fiscalYearOf(new Date('2025-12-31T20:00:00Z'))`
- 수정 전 백엔드(getUTCFullYear) = **2025** (틀림)
- 수정 후 = **2026** (KST로는 2026-01-01 05:00) ✓

케이스:
1. 경계: UTC 늦은 12/31 저녁 instant → KST 다음 해(2026). (핵심 재현)
2. date-string 정상: `new Date('2026-06-01T00:00:00Z')` → 2026 (기존 호출부 회귀).
3. 로컬 컴포넌트(프론트 기존 테스트): `new Date(2026,0,1)`→2026, `new Date(2025,11,31)`→2025 (TZ 불문).
4. `currentFiscalYear()` 계약 갱신: `new Date().getFullYear()` 비교 대신 **KST 연도**로 고정(고정 instant로 결정론적 테스트) — 기존의 로컬-now 가정 제거.
5. `fiscalYearLabel` 불변.

## 완료 기준
- [ ] 프론트/백엔드가 **동일 정본**을 사용(재-export + 동기화 사본).
- [ ] 경계 instant에서 양쪽 모두 KST 연도 반환.
- [ ] 프론트 `npm test` + `cd api && npx vitest run` + type-check + lint 통과.
- [ ] sync 스크립트가 두 파일 모두 동기화(build/dev/test 시 자동).

## 범위 밖
- 회계연도 시작월 변경(현재 1월 고정 유지).
- 다른 로컬 vs UTC 날짜 처리 지점 전수 감사(후속).
