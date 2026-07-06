# 출석 체크 오프라인 지원 계획

- 작성일: 2026-07-06
- 범위: 프론트엔드 전용(`src/`). **백엔드/DB 변경 없음.**
- 대상: 강사 출석 화면 [InstructorAttendancePage.tsx](../../src/components/employee/InstructorAttendancePage.tsx) + 일괄 등록 API 클라이언트 [performance.ts](../../src/lib/api/performance.ts)

## 현재 문제
- 단건 실적(`createPerformanceRecord`)만 오프라인 큐 인터셉트가 있음(performance.ts:35-90).
- 강사가 현장(약전파)에서 가장 많이 쓰는 **일괄 출석 저장(`createBulkRecords`)과 출석 취소(`deletePerformanceRecord`)는 오프라인이면 통째로 실패** — 저장 버튼이 에러 토스트로 끝남.
- 출석 화면은 서버 상태만 렌더링 → 큐에 대기 중인 출석이 화면에 보이지 않아, 저장 성공처럼 보였다가 사라지는 혼란 가능.
- 출석 화면에는 임시보관/동기화 배너가 없음(실적 입력 페이지에는 있음 — EmployeeRecordEntryPage.tsx:114-148).

## 기존 인프라 (재사용 대상)
| 구성요소 | 상태 |
|---|---|
| `useOfflineQueueStore` (Zustand + localStorage) | 단건 `PerformanceDraft` 저장. ATTENDANCE 유형 이미 지원 |
| `useOfflineQueue.syncAll()` | 큐를 **단건 create API로 순차 전송**. 409(중복)는 자동 스킵 소거, 서버 에러는 보존 후 중단 |
| 서버 단건 등록 | ATTENDANCE도 명단(Enrollment) 검증 + P2002 중복→409 반환 → **재동기화 충돌(이미 있는 출석)은 이미 안전** |
| 배너 UX 패턴 | EmployeeRecordEntryPage의 오프라인 경고/„지금 전송" 배너 그대로 복제 가능 |

## 설계 결정

### 1. `createBulkRecords`에 API 레벨 오프라인 인터셉트 (단건과 동일 패턴)
오프라인이면 entries를 **단건 draft N개로 분해**해 기존 큐에 적재하고 성공 형태(`{added: n, requested: n, skipped: 0}`)를 반환.
- 재동기화는 기존 `syncAll()`이 그대로 처리(순차 + 409 중복 자동 스킵) → **신규 동기화 로직 불필요, 충돌 안전성은 서버 유니크 제약이 보장**.
- entries 타입에 표시용 `clientName`/`participantName` 옵션 필드 추가(큐 목록 표시용). 온라인 경로에서 서버로 가도 Zod가 미선언 키를 제거하므로 무해.
- ATTENDANCE·STAFF 둘 다 자동으로 혜택(같은 함수 사용처 전부).

### 2. 오프라인 삭제(출석 취소)는 v1에서 명시적 차단
- **서버에 이미 저장된 출석**의 취소: 오프라인이면 토글 시점에 토스트로 차단 — "오프라인에서는 저장된 출석을 취소할 수 없습니다".
- **이번에 큐잉된 대기 출석**: `removeFromQueue`로 취소 가능(서버 무관).
- 근거: 현장 시나리오의 지배적 작업은 '추가'. 삭제 큐잉은 store 확장·동기화 순서·404 처리 등 표면적을 2배로 키움 → 후속(v2)으로 명시.
- 방어: `handleSave`에서 오프라인 && 삭제 대상 존재 시 저장 차단 토스트(온라인에서 언체크 후 신호가 끊긴 엣지 케이스).

### 3. 출석 패널에 큐 오버레이
해당 `(categoryId, date, recordType=ATTENDANCE)`의 대기 draft를 체크 상태로 함께 렌더 + **"대기" 배지**(동기화 전임을 표시). 오프라인 저장 직후 `load()` 재호출 없이 로컬 상태 갱신(오프라인이라 재조회 불가).

### 4. 동기화 배너 (기존 패턴 복제)
- 오프라인: "⚠️ 오프라인 상태 — 출석은 기기에 임시 보관됩니다 (임시보관 N건)".
- 온라인 && 큐>0: "💾 보관된 실적 N건 전송 가능" + [지금 전송] → `toast.promise(syncAll())` → 완료 후 `load()` 재조회(대기 배지가 실제 기록으로 전환).

### 5. 알려진 한계 (명시)
- **완전 오프라인에서 앱을 새로 열면 명단 자체를 못 불러옴**(GET 응답 캐시 없음). 이번 대상은 "온라인에서 화면을 연 뒤 현장에서 신호가 끊기는" 시나리오. 명단 응답 캐시는 범위 밖(후속).

## 파일 변경
| 파일 | 변경 |
|---|---|
| `src/lib/api/performance.ts` | `createBulkRecords` 오프라인 인터셉트(분해→큐), entries 타입에 표시명 옵션 |
| `src/components/employee/InstructorAttendancePage.tsx` | `useOfflineQueue` 통합: 배너, 큐 오버레이+대기 배지, 오프라인 취소 차단, 저장 방어, 동기화 후 재조회 |
| `src/__tests__/api/performanceOffline.test.ts` | **신규** — 인터셉트 단위 테스트 |
| `src/__tests__/components/InstructorAttendancePage.test.tsx` | **신규** — 화면 오프라인 동작 테스트 |

## 테스트 (구현 검증 기준)
API 인터셉트:
1. 오프라인 + ATTENDANCE 3명 → `addToQueue` 3회(각각 clientId/이름 포함), fetch 미호출, `{added:3, requested:3, skipped:0}` 반환.
2. 오프라인 + STAFF → participantUserId로 큐잉.
3. 온라인 → 기존대로 apiFetch 호출(큐 미사용).

화면:
4. 오프라인 저장 → 대기 배지 표시 + 성공 흐름(에러 아님).
5. 오프라인에서 서버 저장 출석 토글 → 차단 토스트, 상태 불변.
6. 큐>0 && 온라인 → 배너 + [지금 전송] 노출.

## 완료 기준
- [ ] 오프라인에서 출석 체크 저장이 실패하지 않고 큐에 보관된다.
- [ ] 대기 중 출석이 화면에 "대기"로 보인다(사라지지 않음).
- [ ] 온라인 복구 후 전송 시 서버에 반영되고, 이미 있던 출석은 중복 없이 스킵된다(기존 syncAll 409 처리).
- [ ] 오프라인에서 저장된 출석 취소 시도는 명확히 안내되고 차단된다.
- [ ] 신규 테스트 + 기존 전체 테스트 + type-check/lint/build 통과.

## 범위 밖 (후속)
- 삭제(취소) 오프라인 큐잉(v2) — store에 삭제 큐 추가 + 404 무해화.
- 명단/출석 GET 응답 캐시(완전 오프라인 재시작 지원).
- 월별 현황 화면 오프라인.
