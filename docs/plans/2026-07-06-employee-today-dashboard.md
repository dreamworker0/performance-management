# 직원 홈 대시보드(TodayDashboard) 완성 계획

- 작성일: 2026-07-06
- 범위: 프론트엔드 전용(`src/`). 백엔드/DB 변경 없음.
- 대상 화면: [src/components/employee/TodayDashboard.tsx](../../src/components/employee/TodayDashboard.tsx) — 일반 직원(`role: employee`)이 앱 켤 때 첫 착지 화면(`/employee/today`).

## 현재 문제
- 요약 카드 4개가 전부 `—`(빈 값)이고, **레거시 4유형**(프로그램/상담/급식/방문)을 하드코딩 — 현재 도메인의 5유형(`PerformanceRecord`)과 불일치.
- "최근 입력 실적"은 안내 문구만 있는 스텁.
- 색상이 원시 팔레트(`bg-blue-50 dark:bg-blue-950` 등) 하드코딩 — 디자인 시스템 토큰 미준수.

## 데이터 소스 (백엔드 변경 없음)
`useMyRecords`(내 실적)와 동일 패턴을 **날짜=오늘로 좁혀** 재사용:
- `getPerformanceRecords({ from: todayStr, to: todayStr })` → 서버가 `date` 범위로 1차 필터(오늘만).
- 클라이언트에서 `records.filter(r => r.createdById === user.uid)` → 내가 오늘 입력한 실적만.
- `todayStr`는 로컬 기준 `YYYY-MM-DD`. (서버 `date`는 `@db.Date`라 범위 gte/lte로 당일 매칭 — 기존 목록 API 동작과 동일.)
- 로직은 신규 훅 `useTodayDashboard`로 분리(컴포넌트에서 비즈니스 로직 제거 — 훅 컨벤션 준수).

## UI 구성 (모바일 우선, 위→아래)
1. **인사 헤더** — 날짜 + "안녕하세요, {name}님" (기존 유지).
2. **오늘 요약 KPI 2카드** — `오늘 등록 N건`, `오늘 수혜 M명`.
   - 수혜 인원 계산은 `useMyRecords`의 `totalParticipants` reduce 로직 재사용(headCount → 성별4칸 합 → clientId 1명 순).
   - 색은 `primary`/`surface` 토큰 사용(원시 blue 등 금지).
3. **유형별 미니 브레이크다운** — 값이 있는 유형만 칩으로: `개별 2 · 출석부 15 · 단체 1 …`.
   - 라벨은 `RECORD_TYPE_LABEL`, 색은 신규 공유 상수 `RECORD_TYPE_BADGE_CLASS`(아래 재사용 항목) 사용.
4. **실적 입력 CTA** — `+ 실적 입력하기` 버튼(→ `/employee/input`) 유지, 시각적 우선순위 상단 유지.
5. **오늘 입력한 실적 리스트** — 최근순 최대 5건. 각 항목: 유형 배지 + 사업명 + 대상(이용자/단체/직원/집계) + 인원. `내 실적 전체 보기 →`(→ `/employee/my-records`).
   - 상세 펼침/삭제는 넣지 않음(그건 `내 실적` 화면의 책임 — 중복 방지).

## 상태 처리 (누락 없이)
- **로딩**: `SkeletonBox`/`SkeletonList` 스켈레톤(내 실적 화면과 동일 컴포넌트 재사용).
- **빈 상태**(오늘 입력 0건): 친근한 안내 + "실적 입력하기" 유도(레거시 화면 톤 유지).
- **에러**: `useToast`로 실패 토스트 + 인라인 재시도 문구.

## 재사용 (중복 최소화)
- `RECORD_TYPE_LABEL`(types/performance.ts) 그대로 사용.
- **신규 공유 상수 `RECORD_TYPE_BADGE_CLASS`**를 `types/performance.ts`에 추가(유형별 배지 색). 신규 대시보드에서 사용. *기존 `MyRecords.tsx`의 동일 색맵은 이번 범위에서 건드리지 않음(불필요한 리팩토링 배제 — CLAUDE 규칙). 후속 통일은 선택.*
- 수혜 인원 reduce 로직은 훅 안에 동일 규칙으로 구현(현재 `useMyRecords` 내부 지역 함수라 export 대상 아님 — 소규모 중복 허용, 규칙 통일이 목적이면 후속에 shared로).

## 파일 변경
| 파일 | 변경 |
|---|---|
| `src/components/employee/hooks/useTodayDashboard.ts` | **신규** — 오늘 내 실적 로드 + 요약(건수/수혜/유형별) 계산, 로딩/에러 |
| `src/components/employee/TodayDashboard.tsx` | **재작성** — 위 UI 구성, 스텁·레거시 하드코딩 제거 |
| `src/types/performance.ts` | `RECORD_TYPE_BADGE_CLASS` 상수 추가 |
| `src/__tests__/useTodayDashboard.test.ts(x)` | **신규** — 훅 단위 테스트 |

## 테스트 (검증 먼저)
`useTodayDashboard` 단위 테스트(Vitest + RTL `renderHook`), `getPerformanceRecords`/`useAuth` mock:
1. 다른 사람(createdById ≠ uid) 실적은 요약·리스트에서 제외.
2. 유형별 카운트 정확(INDIVIDUAL/ATTENDANCE/AGGREGATE/PARTNER/STAFF 혼합 입력 → 유형별·총건수).
3. 수혜 인원 합산 규칙(headCount 우선 → 성별4칸 합 → clientId 1명).
4. 빈 결과 → 건수 0·리스트 빈 배열, 로딩 종료.
5. API 실패 → 에러 플래그 set, 로딩 종료.

## 완료 기준
- [ ] 오늘 내가 입력한 실적이 요약(건수·수혜·유형별)·리스트에 정확히 반영.
- [ ] 레거시 4유형 하드코딩·`—` 제거, 5유형 기반으로 동작.
- [ ] 로딩/빈/에러 상태 모두 처리.
- [ ] 훅 단위 테스트 통과 + `npm run type-check`/`lint`/`build` 통과.
- [ ] 원시 팔레트 대신 토큰/공유 배지 상수 사용(KPI·레이아웃 영역).

## 범위 밖 (후속 후보)
- 백엔드 `GET /performance-records?mine=true`(createdById 서버 필터) — 지금은 클라 필터로 충분, 후속 최적화.
- "이번 달 누계" 요약, 낙관적 업데이트/React Query 이관, MyRecords 색맵 공유 통일.
- 강사/영양사 홈(별도 화면 존재) — 이번 대상 아님.
