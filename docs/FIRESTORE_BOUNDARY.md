# Firestore 경계 결정표

> 신규 도메인은 PostgreSQL (Cloud Run + Prisma)로 이관되었지만, 일부 영역은 의도적으로 Firestore에 남는다.
> 이 문서는 "어떤 데이터를 어디에 둘 것인가"의 단일 출처(SoT)다.
>
> **갱신일**: 2026-05-26

---

## 1. 경계 원칙

| 저장소 | 적합한 데이터 |
|---|---|
| **PostgreSQL** (Prisma) | 트랜잭션·관계형 무결성·집계 쿼리가 필요한 신규 도메인 — 실적·이용자·사업·단체·상담 |
| **Firestore** | 외부 시스템(Firebase Auth/FCM/Hosting Functions)과의 결합도가 높거나, 문서형·이벤트성·캐시성인 데이터 |

**판단 기준 (의문이 들 때)**:
1. SQL JOIN이 필요한가? → PostgreSQL
2. Firestore 트리거(Cloud Functions)가 이미 붙어 있는가? → Firestore 유지
3. Firebase Auth/FCM과 1:1로 묶이는가? → Firestore
4. 단순 캐시·로그성인가? → Firestore (다만 비용 모니터링 필요)

---

## 2. 현재 Firestore에 남아 있는 도메인 (Canonical)

| 도메인 | Firestore 컬렉션 | 캡슐화 모듈 | 결정 이유 |
|---|---|---|---|
| 기관 신청·승인 워크플로 | `organizations/*` | [src/lib/firestore/organizations.ts](../src/lib/firestore/organizations.ts) | Cloud Functions 트리거(`autoVerifyDocument`, `notifyNewApplication`)와 강결합. 신규 도메인 가입 직후 PostgreSQL의 `Organization` row를 생성하지만, **승인 워크플로 메타데이터 자체는 Firestore**. |
| 사용자 ↔ Auth 매핑 | `users/*` | [src/lib/firestore/users.ts](../src/lib/firestore/users.ts) | `setCustomClaims` 트리거가 이 컬렉션을 watch. PostgreSQL `User` row와 이중 저장 중. (장기적 통합 후보) |
| 피드백 | `feedbacks/*` | [src/lib/firestore/feedbacks.ts](../src/lib/firestore/feedbacks.ts) | `generateFeedbackDraft` 함수가 트리거됨. 트래픽 적고 관계형 무결성 불필요. |
| 알림 (FCM 이력 + 토큰) | `notifications/*` | [src/lib/firestore/notifications.ts](../src/lib/firestore/notifications.ts) | FCM 토큰·발송 이력. 이벤트성·캐시성. |
| 공휴일 캐시 | `system/holidays`, `organizations/{id}/customHolidays/*` | [src/lib/firestore/holidays.ts](../src/lib/firestore/holidays.ts), [src/lib/holidayApi.ts](../src/lib/holidayApi.ts) | `syncHolidaysScheduled` 함수가 매일 갱신. 외부 API 폴백 캐시 역할. |
| 슈퍼관리자 대시보드 캐시 | `system/dashboardStats*`, `system/timeSeriesStats*`, `system/orgRankings*` | [src/lib/firestore/superAdmin.ts](../src/lib/firestore/superAdmin.ts) | `computeDashboardStats` 스케줄 함수가 1시간마다 집계 후 저장. 읽기 전용 캐시. |
| 기관 좌표 (지도) | `organizations/{id}.{lat,lng}` | (현재 컴포넌트에서 직접 업데이트) | 기관 메타 일부. Cloud Run `/api/organizations` 마이그레이션 대상 후보. |
| 사전 등록 직원 명단 | `organizations/{orgId}/preRegistered/*` | (현재 훅에서 직접) | 가입 전 직원 사전 등록. 사용자가 가입하면 PostgreSQL `User`로 승격. 캡슐화 필요. |

---

## 3. 컴포넌트·훅의 Firestore 직접 호출 (위반 — 캡슐화 필요)

다음 파일들은 `firebase/firestore`를 직접 import한다. 단순 type-only import는 OK이지만, 런타임 호출은 `src/lib/firestore/`로 옮겨야 한다.

| 파일 | 위반 내용 | 권장 종착지 |
|---|---|---|
| [src/hooks/useEmployeeManager.ts](../src/hooks/useEmployeeManager.ts) | `organizations/{orgId}/preRegistered` CRUD를 컴포넌트 훅에서 직접 | `src/lib/firestore/preRegistered.ts` 신규 모듈로 추출 |
| [src/hooks/serviceDashboard/loadNotificationStats.ts](../src/hooks/serviceDashboard/loadNotificationStats.ts) | `notifications` 집계 쿼리 직접 호출 | `src/lib/firestore/notifications.ts`에 `getNotificationStats()` 추가 |
| [src/hooks/useServiceDashboard.ts](../src/hooks/useServiceDashboard.ts) | `system/*` 캐시 문서를 `getDoc`으로 직접 | `src/lib/firestore/superAdmin.ts`에 통합 |
| [src/components/superAdmin/OrgApplicationList.tsx](../src/components/superAdmin/OrgApplicationList.tsx) | `users` 컬렉션 쿼리 직접 | `src/lib/firestore/users.ts`에 `findUsersByOrgApplication()` 등 추가 |
| [src/components/superAdmin/OrgMapView.tsx](../src/components/superAdmin/OrgMapView.tsx) | `organizations/{id}` 좌표 `updateDoc` 직접 | `src/lib/firestore/organizations.ts`에 `updateOrgCoords()` 추가 (또는 `/api/organizations/:id/coords` PATCH로 이관) |
| [src/components/superAdmin/dashboard/DashboardOrgTable.tsx](../src/components/superAdmin/dashboard/DashboardOrgTable.tsx) | `organizations/{id}` 좌표 `updateDoc` 직접 | 위와 동일 |

---

## 4. Type-only Import (유지)

다음 두 파일은 Firestore의 `Timestamp`/`FieldValue`/`Converter` 타입만 참조한다. 런타임 부담 없음, 유지.

- [src/types/common.ts](../src/types/common.ts) — `Timestamp`, `FieldValue` 타입 별칭. Firestore 컬렉션을 다루는 모듈이 사용.
- [src/schemas/index.ts](../src/schemas/index.ts) — Zod 기반 `FirestoreDataConverter` 헬퍼.

---

## 5. 마이그레이션 후보 (장기)

다음 도메인은 **현재 Firestore에 있지만 PostgreSQL로 이관 검토 대상**이다. 즉시 옮기지 않는다. 결정 시점은 운영 트래픽·트리거 의존도를 보고 판단.

| 도메인 | 옮길 때 따라오는 작업 |
|---|---|
| `users` 컬렉션 → PostgreSQL `User`로 통합 | `setCustomClaims` 트리거를 Cloud Run 미들웨어로 재구현, 모든 Firestore Rules의 `request.auth.token.role` 의존도 정리 |
| `organizations` 메타 + 기관 신청 워크플로 → `/api/organizations` + `/api/applications` | `autoVerifyDocument` 트리거 로직을 Cloud Run 라우트로 이관, 슈퍼관리자 UI 전면 재작성 |
| `notifications` 발송 이력 → PostgreSQL | FCM 토큰 자체는 Firestore 유지(Functions 트리거 호환). 이력만 SQL로 옮기는 분리도 가능. |

이 마이그레이션들은 단독 PR로 진행하고, 진행 전 이 문서를 반드시 갱신한다.

---

## 6. 새 기능 추가 시 결정 흐름

```
┌─────────────────────────────────┐
│ 새 도메인이 필요해졌다           │
└─────────────────────────────────┘
              │
              ▼
   SQL JOIN/집계가 필요한가?
              │
       ┌──────┴──────┐
       │             │
      YES           NO
       │             │
       ▼             ▼
  PostgreSQL    Firebase Auth/
  (Prisma)      FCM/Functions
                트리거와 강결합?
                      │
                ┌─────┴─────┐
               YES         NO
                │           │
                ▼           ▼
            Firestore   PostgreSQL
                        (기본값)
```

규칙으로 강제할 항목:
- 컴포넌트에서 `import 'firebase/firestore'` 금지 (type-only는 예외).
- Firestore 접근은 반드시 `src/lib/firestore/*` 모듈을 통한다.
- 신규 도메인 라우트는 `api/src/routes/`에 추가하고 `routes/index.ts`에 등록.
