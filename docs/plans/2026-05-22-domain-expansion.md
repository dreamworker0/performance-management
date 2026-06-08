# 사회복지관 실적관리 PWA — 도메인 모델·MVP 확장 플랜

## Context

현 프로젝트는 Firebase Hosting + Cloud Run + Cloud SQL(Postgres) 기반 PWA로 보일러플레이트 단계까지 완성됐지만, 사회복지관의 실제 워크플로(구글 시트로 운영 중)와 도메인 모델이 어긋난다. 사용자는 시트 기반 운영을 그대로 시스템화하고자 하며 6라운드 인터뷰로 핵심 요구사항이 확정됐다.

가장 큰 미스매치:

- **관항목 계층 부재** — 현재는 단일 `ProgramCategory` enum(`EDUCATION`/`LEISURE`/…). 시트는 대→중→소→세목 4계층 트리.
- **이용자(Client) 모델 부재** — 실적이 익명 코드/집계 인원수로만 저장. 시트는 이용자별 1행 출석부 방식.
- **권한 3단계만 존재** — `teamLeader`·`instructor`(강사) 흔적 없음.
- **목표 수치·진척률 기반 부재** — 시트의 "목표회/건·실인원·연인원" 컬럼 미반영.
- **팀(Team)·마스터 데이터(행정동/장애유형/소득) 없음.**

이번 작업의 목표는 위 갭을 메우는 **신규 도메인 모델 + MVP UI**를 단계적으로 구축하는 것. 데이터 마이그레이션은 하지 않는다(새 DB 신규 시작).

---

## 인터뷰 결과 요약

| 항목 | 결정 |
|---|---|
| 관항목 계층 | 4단계 고정(대/중/소/세목), 세목 nullable. leaf = 사업 단위 = 목표·실적의 주키 |
| 사업세부분류 | 세목 단계와 동일 |
| 1일 다회 참여 | 각 회차가 별도 행 (회차 식별 필드 필수, `일별횟수`는 항상 1) |
| 이용자 데이터 | `Client`(식별자) + `ClientProfile`(인구통계) 분리, 권한 차등 가능 |
| 종결 처리 | Soft delete + `closureReason` + 과거 실적 보존 |
| 권한 | 5단계: superAdmin / admin / teamLeader / employee / instructor |
| 팀장 | 자기 팀 데이터 전체 조회·수정 |
| 강사 | Firebase Auth 계정 발급, 본인 담당 사업만 조회·입력 |
| 직원 | 기관 전체 조회, `createdBy`=본인인 실적만 수정·삭제 |
| 팀 구조 | 1단계 마스터, 직원과 1:N |
| 마스터 데이터 | 기관별 테이블 (`AdminDistrict`, `DisabilityType`, `IncomeBracket`) |
| 결재 | 없음 — 입력 즉시 확정 |
| 유료/무료 | `isPaid` 플래그만 (금액 미저장) |
| 목표 단위 | `targetCount` 단일 숫자 (회/건 통용) + `targetUniquePeople`(실인원) + `targetTotalPeople`(연인원) |
| 이용자번호 | 자동 생성 기본 + 관리자 수동 재정의 |
| 이용자번호 정책 (8차 보강) | `Organization.clientNumberPolicy` 4종 — `AUTO`/`MANUAL`/`HYBRID`/`HIDDEN`. 기관 설정 화면에서 토글 |
| 관항목 단계 정책 (8차 보강 → 9차 재설계) | ~~`Organization.categoryLevelCount` 3/4단계~~ → **`CategoryYearPolicy(orgId, fiscalYear, levelLabels[])`로 회계연도별 1~5단계 + 단계명 커스터마이즈**(2026-05-25). 기관·연도 모두 자유. 회계연도는 양력 1월 고정 |
| 이용자 프로필 커스텀 필드 (9차) | `Organization.clientExtraFieldsDef` + `ClientProfile.extraValues` — 기관별로 인구통계 항목(직업·복지카드 등) 자유 정의. 타입 5종(text/number/date/select/textarea) |
| 사업별 비담당 instructor 입력 허용 (9차) | `Category.allowNonAssigneeInput Bool @default(false)` — true면 `assignedUserIds`와 무관하게 모든 instructor 입력 허용 |
| 이용자 종결 이력 (8차 보강) | `Client`의 마지막-actor 컬럼 폐기 → `ClientStatusChange` 이력 테이블로 시계열 누적(close/reactivate, actor, reason) |
| 주요 입력 UX | 출석부형 일괄 입력 (필수), 개별 입력은 보조 |
| 실적 입력 유형 | **5가지 공존** — 개별 / 출석부 일괄 / 집계(캠페인·후원) / 단체 협력 / 직원 대상. 입력 시점에 직원이 자유 선택 |
| 집계형 차원 | 기본 4칸(무료남/무료여/유료남/유료여) + 사업별 추가 메트릭 칸 |
| 단체 협력 | `PartnerOrganization` 마스터 테이블(기관별 소속, 단체명·연락처·유형) |
| 직원 대상 | `User` 모델 직접 참조 (출석부와 동일 방식, 이용자/직원 분리 유지) |
| 집계 회차 | (categoryId, date)당 **자유 행 수** — 행 자체가 "그날 몇 회 진행"의 의미. UNIQUE 제약 없음 |
| 단체 유형 | `PartnerType` 기관별 마스터 테이블 (행정동·장애유형과 동일 패턴) |
| 진척률 모드 | 유형별 분기 — 개별/출석부/직원 = distinct 참여자 / 집계 = **행 수가 실인원**, sum이 연인원 / 단체 = sum(headCount) |
| STAFF 유형 사업 격리 | 관항목 leaf의 `isInternal Bool` 플래그 — true인 leaf에만 STAFF 입력 허용. 이용자 사업에 직원 참여 실적 미혼입 |
| 집계형 추가 칸 정의 | 관항목 leaf의 `extraFieldsDef JSON` — 관리자가 사업 만들 때 칸 이름·타입 정의, 입력 폼이 동적 렌더링 |
| AGGREGATE 행 메타 | `note` 단일 텍스트만 (장소·시간 별도 필드 없음, 필요 시 note에 자유 기재) |
| 유형 혼합 정책 | 한 사업에 5유형 자유 혼합 (관항목 leaf에 `allowedRecordTypes` 같은 제약 없음). 단 STAFF는 `isInternal=true`만 |
| 단체 필드 | 최소 필드 — `name`, `partnerTypeId`, `contactName?`, `phone?` |
| 출석부 명단 등록 | 사업(leaf)별 이용자 명단 **사전 등록** (`ProgramEnrollment` 모델). 출석부 입력·출력은 이 명단 기반. 시트 '출석부명단등록' 탭과 동일. |
| 출석부 출력(매트릭스) | 이용자×날짜 매트릭스 뷰 — O/슬래시 표시 + 일자별·이용자별 총합 자동. 시트 '출석부출력' 탭과 동일. |
| 운영일지(DailyOperationLog) | 일부 사업(밑반찬배달·무료급식 등)은 일자별 종합 보고서 작성. 메뉴·식단사진·수행인력·문제점·미수령사유·기타. 실적(재적·금일·금월·누계)은 자동 집계. |
| 운영일지 결재 | 기관 기본 결재 체인(`Organization.defaultApprovalChain`) + 사업별 오버라이드(`Category.approvalChainOverride`). 실적 1행 단위는 결재 없음 유지. |
| 직급(position) | `User.position` 자유 텍스트 — **직원 등록·수정 폼에서 함께 입력**. 결재 단계 매칭은 position 문자열 비교. 자주 쓰는 값은 autocomplete으로 추천(과거 입력값 캐싱). |
| 일지 서식 | `OperationLogTemplate` 기관별 마스터 — 사업마다 일지 필드 set이 다름(급식=메뉴/사진/미수령, 교육=교수/수강생수/타). leaf의 `operationLogTemplateId` FK로 선택. |
| 첨부 파일 | 사진만(jpg/png) Cloud Storage. PDF·동영상·문서 미지원. mime 검증·용량 한도 강제. |
| 알림 채널 | **인앱(벨 아이콘·목록) + PWA 푸시(FCM)**. 이메일·SMS 미지원. |
| 공지 대상 | 전체/팀/역할/사업 담당자/개인 — Announcement.targetType + targetIds JSON으로 다대상 표현 |
| 목표 시간 차원 | **연도 + 월별**. Goal 테이블에 year, month?(nullable이면 연간) 컬럼. |
| 목표 단위 | 사업(leaf) + 팀 + 직원(개인 KPI) — Goal / TeamGoal / UserGoal 3종 테이블 |
| 감사 로그 | **읽기 + 쓰기 전수 + PII 접근까지** 모두 기록. 단 부하 큼 → 단계적 활성화 권고(M2: 쓰기만, M5: PII 읽기 추가, M7: 일반 읽기까지). |
| 온보딩 | 대시보드 **체크리스트 카드** + 단계 가이드 — 기관 상태(관항목/직원/이용자/결재체인 등)에서 derived. 별도 DB 모델 없음. |
| 디바이스 | 모바일·데스크톱 둘 다 (반응형) |
| 표준 보고서 | 일일 출석표(을다수) + 월/분기/연 자동 집계 — MVP 이후 |
| MVP 범위 | 관항목 + 이용자 + 실적 입력 + 진척률 (M1~M4) |
| 데이터 이관 | 안 함 (시트는 아카이브) |
| **운영 분류 ↔ RecordType (7차)** | 개별=INDIVIDUAL+ATTENDANCE / 대량=AGGREGATE+PARTNER / 직원=STAFF (별도 KPI) |
| **시트 표 5종 자체구현 (7차)** | 외부 BI 도구 미사용, React + `recharts`로 1:1 재현. M8 단계 |
| **회원 대시보드 (7차)** | Client 마스터 기반 별도 화면(`MemberDashboard.tsx`). 실적 BI(`BiDashboard.tsx`)와 분리 |
| **이용자1인 화면 (7차)** | M1 `ClientDetailPage.tsx`로 흡수 (시트 '이용자1인 서비스현황' 대체) |
| **지도 시각화 (7차)** | M8 = 행정동 단위 카운트(라이브러리 불요) / M8.5 = 좌표 점 지도 |
| **STAFF 나이대 (7차)** | `User.birthDate?` M8에서 신규 추가 |
| **AGGREGATE/PARTNER 나이대 (7차)** | '나이미상' 행으로 별도 표기, 합계에는 포함 |
| **Excel 내보내기 (7차)** | 시트 그대로 산출물 필요 → `exceljs` vs `xlsx` M8 진입 시 확정 |

---

## 실적 입력 5유형 (신규 — 2차 인터뷰)

기존 플랜은 "이용자별 1행"만 가정했으나, 사회복지관 실무는 5가지 입력 패턴이 공존한다. 사업(=관항목 leaf)당 유형을 고정하지 않고 **입력 시점에 직원이 선택**한다 — UI에서 유형 토글 → 그에 맞는 폼 표시.

| # | 유형 | 참여자 식별 | 핵심 필드 | UX |
|---|---|---|---|---|
| 1 | **개별(INDIVIDUAL)** | `clientId` 필수 | client, date, session, isPaid | 1줄씩 입력 (RecordSingleForm) |
| 2 | **출석부 일괄(ATTENDANCE)** | `clientId` 필수 (다수) | 1과 동일 데이터 구조 — UI만 다름 | 날짜+사업 선택 → 명단 체크박스 (AttendanceSheet) |
| 3 | **집계(AGGREGATE)** | 식별 안 함 | freeMaleCount, freeFemaleCount, paidMaleCount, paidFemaleCount, extraMetrics(JSON, 사업별 추가 칸) | 단일 폼, 4칸 + 사업별 메트릭 칸 |
| 4 | **단체(PARTNER)** | `partnerId` FK + headCount | partner, headCount, isPaid, note(활동내역) | 단체 선택 + 인원수 입력 |
| 5 | **직원(STAFF)** | `participantUserId` FK (다수) | 2와 동일 구조이되 참여자가 User | 직원 명단 체크박스 (출석부 동일) |

**데이터 모델 처리**: 유형 1·2는 DB상 동일 구조(차이는 입력 UI). 유형 3·4·5는 각각 다른 필드 set 필요. → 단일 `PerformanceRecord` 테이블에 `recordType` enum + 유형별 nullable 필드(`clientId?`, `participantUserId?`, `partnerId?`, `headCount?`, `aggregateCounts?` 등) + PostgreSQL **부분 UNIQUE 인덱스**로 유형별 중복 방지. (Plan agent 결정 사항 — Phase 2에서 재검증)

**부분 UNIQUE 인덱스** (PostgreSQL partial index):
- INDIVIDUAL/ATTENDANCE: `UNIQUE(clientId, categoryId, date, session) WHERE recordType IN ('INDIVIDUAL','ATTENDANCE')`
- AGGREGATE: **UNIQUE 없음** — (categoryId, date)당 N행 자유. 각 행이 "그날 1회 진행" 의미.
- PARTNER: `UNIQUE(partnerId, categoryId, date, session) WHERE recordType = 'PARTNER'`
- STAFF: `UNIQUE(participantUserId, categoryId, date, session) WHERE recordType = 'STAFF'` + STAFF는 `categoryId`가 `isInternal=true`인 leaf인지 application-level 검증 (또는 DB CHECK)

**진척률 계산 (유형별 분기)**:
| 유형 | 실인원 (uniquePeople) | 연인원 (totalPeople) |
|---|---|---|
| 개별/출석부 | distinct(clientId) | COUNT(*) |
| 집계 | **COUNT(*) of AGGREGATE rows** (행 수 = 사업 진행 회수) | SUM(freeMaleCount + freeFemaleCount + paidMaleCount + paidFemaleCount + extraMetrics 모든 숫자) |
| 단체 | distinct(partnerId) | SUM(headCount) |
| 직원 | distinct(participantUserId) | COUNT(*) |

→ 한 사업에 여러 유형 섞이면 각 유형 계산 후 단순 합산(`uniquePeople` 합 + `totalPeople` 합). 단, distinct는 유형 내부에서만 적용(개별-집계 간 중복 제거 불가).

**라우트 영향**:
- `POST /api/performance-records` body에 `recordType` 분기, Zod 스키마도 유형별 분기
- `POST /api/performance-records/bulk` — 출석부(2)와 직원(5) 둘 다 처리
- `POST /api/performance-records/aggregate` — 집계형 전용 (단순 폼)
- `POST /api/performance-records/partner` — 단체형 전용
- 신규 라우트 `/api/partners` (단체 마스터 CRUD)
- 신규 라우트 `/api/enrollments` (사업별 명단 CRUD — `GET /api/enrollments?categoryId`, `POST /api/enrollments` bulk 추가, `DELETE /api/enrollments/:id`)
- 신규 라우트 `GET /api/categories/:id/attendance-matrix?year&month` — 명단 × 일자 매트릭스 응답 (서버측에서 집계 후 JSON)

---

## 출석부 명단 + 매트릭스 출력 (신규 — 3차 인터뷰)

시트 운영의 핵심 워크플로 한 단계 더 추가됨:

1. **명단 등록** (`출석부명단등록` 탭) — 사업(leaf)별로 그 사업에 참여할 이용자 명단을 사전 등록. 등록 시 그 이용자의 **유료/무료 기본값**과 **담당자**도 함께 지정.
2. **출석부 입력** (`출석부입력` 탭) — 등록된 명단 기반으로 일자별 체크. 명단에 없는 이용자는 입력 불가 (또는 명단 등록 유도).
3. **출석부 출력** (`출석부출력` 탭) — 명단 × 한 달(31일) 매트릭스로 출석 현황 시각화. O/슬래시(/), 일자별 총합, 사람별 총합 자동 계산. 시트 수식: `=IF(COUNTIFS(실적DB, 사업, 일자, 이름) > 0, "O", "/")`.

**모델**: `ProgramEnrollment` — 사업(leaf) ↔ 이용자 N:M, UNIQUE(categoryId, clientId). 명단에 `defaultIsPaid`, `note`, `registeredBy` 보관.

**컴포넌트**:
- `admin/EnrollmentManager.tsx` — 사업 선택 → 명단 조회·추가·제거. 이용자 일괄 추가(검색·다중 선택).
- `admin/AttendanceMatrixView.tsx` — 사업 + 연·월 선택 → 매트릭스 표시. 입력 화면(`AttendanceSheet`)에서 직접 진입 가능. 행 = 명단 이용자, 열 = 1~31일, 셀 = O/슬래시.

**5유형과의 관계**:
- **ATTENDANCE/INDIVIDUAL**: 명단 필수 (POST 시 enrollment 존재 검증). 매트릭스 뷰 적용.
- **AGGREGATE/PARTNER/STAFF**: 명단 무관 (개별 이용자 식별 안 함). 매트릭스 뷰 적용 안 함.

---

## 운영일지(DailyOperationLog) + 결재 워크플로 (4차 인터뷰)

밑반찬배달·무료급식 같은 일부 사업은 일자별 **종합 보고서**(운영일지)를 작성. 출석부(실적)는 시스템이 자동 집계, 영양사가 메뉴·사진·문제점 등 부가 정보를 입력하고 5단계 결재를 받는다.

### 모델: `DailyOperationLog`
| 필드 | 타입 | 설명 |
|---|---|---|
| id | String | |
| organizationId | String | 격리 |
| categoryId | String | 운영일지 대상 사업(leaf), `requiresOperationLog=true` |
| date | Date | |
| menu | String? | 금일메뉴 (예: "아욱국, 우육낙지볶음, 메추리알조림") |
| photoUrls | String[] | 식단사진 등 (Cloud Storage URL) |
| staffNote | String? | 수행인력 |
| issues | String? | 문제점 및 건의사항 |
| undeliveredReason | String? | 도시락/밑반찬 미수령 사유 |
| etc | String? | 기타사항 |
| status | enum | DRAFT/SUBMITTED/APPROVED/REJECTED |
| createdBy | User FK | 영양사 등 입력자 |
| `@@unique([categoryId, date])` | | 사업별 일별 1건 |

집계 표시 필드(`재적인원`, `금일실적`, `금월실적`, `실적누계`)는 저장하지 않고 조회 시 `PerformanceRecord` 집계로 동적 계산.

### 모델: `ApprovalStep`
DailyOperationLog 1건당 N개 결재 단계.
| 필드 | 타입 |
|---|---|
| id | String |
| logId | DailyOperationLog FK |
| stepOrder | Int (1~N) |
| requiredPosition | String (예: "영양사", "담당", "팀장", "부장", "관장") |
| approverId | User FK? (실제 결재자) |
| status | enum (WAITING/APPROVED/REJECTED) |
| decidedAt | DateTime? |
| note | String? (반려 사유) |

기관 설정에서 결재 체인 기본 정의(`Organization.defaultApprovalChain JSON`). 사업별 다를 수 있게 leaf의 `approvalChainOverride JSON?`.

### Category 추가 필드
- `requiresOperationLog Bool @default(false)` — true면 일자별 운영일지 입력 화면 노출
- `operationLogTemplateId String?` — 일지 서식 마스터 FK (필드 set 정의)
- `approvalChainOverride Json?` — 기관 기본 체인 덮어쓰기

### 신규 모델: `OperationLogTemplate`
기관별 일지 서식 마스터. 사업마다 일지 필드가 다른 문제 해결.
| 필드 | 타입 | 설명 |
|---|---|---|
| id | String | |
| organizationId | String | |
| name | String | 예: "급식 일지", "교육 일지" |
| fieldsDef | Json | `[{ key, label, type: "text"\|"image[]"\|"int"\|"decimal", required }]` — 동적 필드 정의 |
| `@@unique([organizationId, name])` | | |

DailyOperationLog는 이 템플릿을 참조하고, 실제 값은 `customValues Json`(템플릿 fieldsDef와 대조 검증). 즉 모델은 `menu/photoUrls/staffNote/issues/...` 고정 필드를 두는 대신 **단일 `customValues Json`**으로 통일(현재 플랜의 고정 필드 안은 폐기).

### User 추가 필드
- `position String?` — 직급. role(시스템 권한)과 별도 차원. 결재 단계 매핑용.
  - 직원 등록·수정 폼에 텍스트 입력 (autocomplete으로 기존 값 추천)
  - 자주 쓰는 값(예: 영양사/담당/팀장/부장/관장)이 자동으로 옵션 누적

### 라우트
- `GET/POST/PATCH/DELETE /api/operation-logs?categoryId&from&to`
- `POST /api/operation-logs/:id/submit` — 결재 흐름 시작 (status=SUBMITTED, 1단계 활성화)
- `POST /api/operation-logs/:id/approve` — 본인 단계 승인 (다음 단계로)
- `POST /api/operation-logs/:id/reject` — 반려 (반려 사유 필수, status=REJECTED)
- `POST /api/uploads/photo` — Cloud Storage 업로드 → URL 반환

### 컴포넌트
- `admin/OperationLogTemplateManager.tsx` — 기관별 일지 서식 마스터 CRUD (필드 정의 UI: key/label/type/required)
- `admin/DailyOperationLogForm.tsx` — 사업+날짜 → 템플릿 fieldsDef 기반 동적 폼 + 자동 집계 표시
- `admin/DailyOperationLogReport.tsx` — 시트 양식과 동일 레이아웃 출력, PDF 내보내기
- `admin/ApprovalQueue.tsx` — 본인 직급(position) 기준 대기 결재 목록
- `admin/ApprovalChainSettings.tsx` — 기관 기본 결재 체인 + 사업별 오버라이드 편집
- `common/PhotoUploader.tsx` — Cloud Storage 직접 업로드 (jpg/png 한정, mime·용량 검증)
- `common/DynamicFormRenderer.tsx` — `fieldsDef`+`customValues` 렌더 (집계 `extraFieldsDef`와 공용 가능)

### 마일스톤 배치
- **M2**: `DailyOperationLog` + `ApprovalStep` 모델만 마이그레이션 (UI는 미구현)
- **M5**: 운영일지 UI + 결재 워크플로 + 사진 업로드 (MVP 외 — 별도 단계)
- 운영일지가 핵심인 사업(밑반찬·경로식당)부터 우선 활성화

---

## 알림·공지·목표 관리 (5차 인터뷰)

기관 운영 도구로서 결재 알림, 공지, KPI 관리까지 필요. 별도 큰 영역으로 **M6 단계**에 묶어 구현.

### 1) 알림(Notification)
**채널**: 인앱(벨 아이콘 + 목록 화면) + PWA 푸시(Firebase Cloud Messaging). 이메일·SMS 미지원.

**트리거 종류**:
- 결재 대기: SUBMITTED 시 1단계 결재자에게, 승인 시 다음 단계 결재자에게
- 결재 결과: 본인이 작성한 운영일지가 APPROVED/REJECTED
- 목표 알림: 월말 진척률 < 임계점 시 사업 담당자·팀장에게
- 공지 도착: 본인 대상 새 공지 게시 시
- (확장) 이용자 종결, 새 명단 등록 등

**모델**:
| 필드 | 타입 |
|---|---|
| id | String |
| organizationId | String |
| userId | User FK (수신자) |
| type | enum (APPROVAL_REQUEST/APPROVAL_RESULT/GOAL_ALERT/ANNOUNCEMENT/SYSTEM) |
| title | String |
| body | String |
| link | String? (앱 내 이동 경로) |
| isRead | Bool |
| createdAt | DateTime |

**부가 모델**: `UserDeviceToken`(userId, fcmToken, platform, lastSeenAt) — FCM 전송용. MVP 푸시 미사용 시 모델만 두고 미발송.

### 2) 공지사항(Announcement)
**대상 표현**: `targetType` enum(ALL/TEAM/ROLE/CATEGORY/USER) + `targetIds Json` (배열). 다대상은 같은 공지를 여러 row로 저장하거나 한 row + targetIds 다중. 단순화 위해 **1공지 = 1 targetType**.

**모델**:
| 필드 | 타입 |
|---|---|
| id | String |
| organizationId | String |
| title | String |
| body | String (마크다운) |
| targetType | enum (ALL/TEAM/ROLE/CATEGORY/USER) |
| targetIds | Json (Team/User/Role/Category ID 배열, ALL이면 빈 배열) |
| startAt | DateTime |
| endAt | DateTime? |
| createdBy | User FK |
| photoUrls | String[] (jpg/png 첨부) |

**부가 모델**: `AnnouncementRead`(announcementId, userId, readAt) — `@@unique([announcementId, userId])`. 읽음 추적·미독자 카운트.

### 3) 목표(Goal/TeamGoal/UserGoal)
연간 + 월별 차원 + 3단위(사업·팀·직원).

**모델 1: `Goal`** (사업 단위)
| 필드 | 타입 |
|---|---|
| id | String |
| organizationId | String |
| categoryId | FK to leaf |
| year | Int |
| month | Int? (NULL이면 연간 목표) |
| targetCount | Int? |
| targetUniquePeople | Int? |
| targetTotalPeople | Int? |
| `@@unique([categoryId, year, month])` | |

기존 `Category.targetCount/targetUniquePeople/targetTotalPeople` 필드는 **drop** (Goal로 일원화).

**모델 2: `TeamGoal`** (팀 단위)
| 필드 | 타입 |
|---|---|
| id | String |
| organizationId | String |
| teamId | FK |
| year | Int |
| month | Int? |
| metric | enum (TOTAL_RECORDS/UNIQUE_CLIENTS/OPERATION_LOGS) |
| target | Int |
| `@@unique([teamId, year, month, metric])` | |

**모델 3: `UserGoal`** (개인 KPI)
동일 구조, `userId` FK. `@@unique([userId, year, month, metric])`.

**진척률 계산**: 사업(`computeProgress(categoryId, year, month?)`) + 팀(`computeTeamProgress(teamId, year, month?, metric)`) + 직원(`computeUserProgress(userId, year, month?, metric)`).

### 라우트
- `GET /api/notifications?isRead=false`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`
- `POST /api/device-tokens` — FCM 토큰 등록
- `GET/POST/PATCH/DELETE /api/announcements`
- `GET /api/announcements/me?activeOnly=true` — 본인 대상 공지
- `POST /api/announcements/:id/read`
- `GET/POST/PATCH/DELETE /api/goals?categoryId&year&month`
- `GET/POST/PATCH/DELETE /api/team-goals`, `/api/user-goals`
- `GET /api/dashboard/me` — 본인 KPI 진척률 종합

### 컴포넌트
- `common/NotificationBell.tsx` (헤더 벨 + 드롭다운, 읽지 않음 카운트)
- `common/NotificationListPage.tsx` (전체 알림 페이지)
- `admin/AnnouncementManager.tsx` (공지 작성·대상 선택 UI)
- `common/AnnouncementBanner.tsx` (메인 화면 상단 활성 공지 노출)
- `admin/GoalManager.tsx` (사업·팀·직원 목표 관리 탭)
- `employee/MyKpiDashboard.tsx` (본인 진척률 + 팀 진척률)
- `common/PushPermissionPrompt.tsx` (FCM 알림 권한 요청 모달)

### M6 마일스톤 (운영일지 M5 직후)
- Prisma: Notification·Announcement·AnnouncementRead·Goal·TeamGoal·UserGoal·UserDeviceToken 추가
- Category에서 targetCount/Unique/Total 필드 drop, 데이터 Goal로 마이그레이션
- Firebase Cloud Messaging 설정 + Service Worker 푸시 수신
- 알림 발송 헬퍼: `sendNotification(userId, type, payload)` (DB insert + FCM 푸시 동시)
- 검증: 결재 SUBMITTED → 1단계 결재자에게 인앱+푸시. 공지 ALL 게시 → 전 직원 알림. 월말 cron으로 목표 임계 미달 알림.

---

## 감사 로그·온보딩 (6차 인터뷰)

### 1) 감사 로그(AuditLog)

읽기·쓰기 모두 + PII 접근까지 기록. **부하가 큼**(특히 일반 READ까지 포함하면 트래픽 폭증) → 단계적으로 켠다.

**모델: `AuditLog`**
| 필드 | 타입 | 설명 |
|---|---|---|
| id | String | |
| organizationId | String | |
| userId | User FK? (시스템 작업 시 NULL) |
| action | enum | CREATE/READ/UPDATE/DELETE/LOGIN/LOGOUT/EXPORT/APPROVE/REJECT/PII_VIEW |
| resourceType | String | "Client", "ClientProfile", "PerformanceRecord", "OperationLog" 등 |
| resourceId | String? | 단건 작업일 때만 |
| metadata | Json? | UPDATE 시 before/after, READ 시 query 파라미터, LOGIN 시 IP/UA 등 |
| ipAddress | String? | |
| userAgent | String? | |
| createdAt | DateTime | `@@index([organizationId, createdAt])`, `@@index([userId, createdAt])` |

**구현 방식**:
- API 라우트에 `audit(req, action, resourceType, resourceId, metadata?)` 헬퍼 호출
- Express 미들웨어로 모든 응답에 기본 READ 자동 기록 (M7만)
- PII_VIEW는 `ClientProfile`/PII 필드 포함 응답 직전에 명시 호출 (M5부터)
- 보존 기간: 기본 3년, organization 설정으로 변경 가능
- 큰 운영 부하 → **DB 파티셔닝**(월별) 또는 별도 시계열 DB(BigQuery·CloudSQL 별도 인스턴스) 고려 — MVP는 같은 Postgres에 두고 시작

**단계적 활성화 (마일스톤)**:
- **M2**: 쓰기 작업만 (CREATE/UPDATE/DELETE/APPROVE/REJECT)
- **M5**: PII_VIEW 추가 (ClientProfile 조회 시 명시 기록)
- **M7**: 일반 READ까지 전수 (성능·용량 영향 모니터링하며 점진 활성)

**조회 화면**: `admin/AuditLogViewer.tsx` (필터: 일자·사용자·action·resourceType, CSV 내보내기, 페이지네이션 필수). superAdmin·admin만 접근.

### 2) 온보딩 체크리스트

**구현 원칙**: 별도 DB 모델 없이 기관 상태에서 derived. `GET /api/onboarding/status`가 각 항목의 완료 여부를 계산해 반환.

**체크 항목** (기본 8단계):
1. 기관 정보 작성 (name, address, phone)
2. 결재 체인 기본 설정 (`Organization.defaultApprovalChain` 비어있지 않음)
3. 마스터 데이터 입력 (행정동·소득구분·장애유형·단체유형 각 1건 이상)
4. 관항목 트리 (leaf 1건 이상)
5. 직원 등록 (User 2명 이상, position 포함)
6. 일지 서식 (OperationLogTemplate 1건 이상, 운영일지 쓰는 경우만)
7. 이용자 등록 (Client 1건 이상)
8. 첫 실적 입력 (PerformanceRecord 1건 이상)

**컴포넌트**: `admin/OnboardingChecklist.tsx` — 대시보드 상단 카드. 각 항목 완료 시 체크·축하 표시, 미완료 시 해당 화면으로 바로가기 버튼. 모두 완료 후 사용자가 "닫기" 누르면 `User.onboardingDismissed=true` (이 필드만 추가).

**라우트**: `GET /api/onboarding/status` (현재 organization의 8항목 상태 boolean 배열), `POST /api/onboarding/dismiss` (사용자가 닫음).

### M7 마일스톤 (감사로그·온보딩, M6 직후)
- Prisma: AuditLog 추가, User에 `onboardingDismissed Bool` 추가
- 미들웨어: `audit(...)` 헬퍼 일괄 적용
- 일반 READ 자동 기록 (성능 모니터링)
- 컴포넌트: AuditLogViewer, OnboardingChecklist
- 검증: 100건 쓰기 → AuditLog 100행. ClientProfile 조회 1회 → PII_VIEW 1행. 신규 기관 첫 로그인 시 체크리스트 0/8 → 항목 완료할 때마다 비율 갱신.

**UI 영향 — M2 보강 필요**:
- `employee/RecordTypeSelector.tsx` (5유형 토글)
- `employee/AttendanceSheet.tsx` (clientId 모드)
- `employee/StaffAttendanceSheet.tsx` (userId 모드, AttendanceSheet 재사용 가능)
- `employee/AggregateRecordForm.tsx` (4칸 + 메트릭)
- `employee/PartnerRecordForm.tsx`
- `admin/PartnerManager.tsx` (단체 마스터 관리)

---

## 통계·BI 모듈 (7차 인터뷰)

사용자가 시트로 운영 중인 통계 화면 묶음(`1. 실적관리시스템(통합통계)` 시트 + Looker Studio 추정 실적/회원 대시보드)을 시스템에 자체 구현. 외부 BI 도구 연동 아닌 React 자체 화면으로 1:1 재현하고, 운영 분류("개별/대량/직원")와 시스템 `RecordType` 5종을 명확히 매핑한다.

### 화면 카탈로그 (4갈래)

**(A) 시트 직접 이식 — 보고서 양식 표 5종**
1. `대분류실적확인` — level=1 노드 단위
2. `중분류실적확인` — level=2 노드 단위
3. `소분류실적확인(연간)` — **leaf 단위** + 연인원달성율(%) + 막대그래프
4. `나이대별실적확인(중)` — 중분류 1개 선택 → 0대~90대 이상 10단계 + 나이미상
5. `나이대별실적확인(소)` — leaf 1개 선택 → 동일

**(B) 이용자 360** — 시트 `이용자1인 서비스현황` 탭
- 이용자 카드(이름·성별·연락처·생년월일·만 나이·소득구분·주소·행정동) + 사업별 참여 누적 표 + 참여 이력 상세
- **M1 `ClientDetailPage.tsx`로 흡수** (BI 모듈 X). M2 입력 후 누적·이력 섹션 활성화.

**(C) 실적 BI 대시보드** — PerformanceRecord 기반
- KPI: 실인원 · **개별 연인원** · **대량 연인원** · STAFF 연인원
- 필터: 기간 / 소속(=Team) / 사업
- 이용자 4축 분포: 성별 / 생애주기(나이대) / 유료무료 / 소득구분 — 모두 도넛 + 가로막대(성별 스택)
- 사업별 연인원·실인원 표 + 트리맵 + 날짜별 라인차트
- 대량 이용자 별도 섹션(표 + 트리맵, 유료·무료 분리)

**(D) 회원 대시보드** — Client 마스터 기반 (실적 입력 여부 무관)
- KPI: 전체 회원수 / 활성 / 종결
- 회원 현황: 성별·나이대·소득구분 분포 (도넛 + 성별 스택 가로막대)
- **지역**: 1차안 행정동 막대(M8) / 2차안 좌표 점 지도(M8.5)

(C)와 (D)의 결정적 차이: (C)는 실적 기반(실적 있는 이용자만), (D)는 Client 전체. 같은 인구통계 축을 쓰지만 데이터 소스가 달라 분리 화면.

### 7차 인터뷰 결정 사항

| 항목 | 결정 |
|---|---|
| 마일스톤 위치 | **M8 신규 단계로 분리** (M7 감사로그 후) |
| 이용자1인 화면 | M1 `ClientDetailPage.tsx`로 흡수. M2 이후 이력 섹션 활성화 |
| "대량 연인원" 매핑 | **AGGREGATE + PARTNER만** "대량". STAFF는 **별도 KPI** |
| 나이대별 STAFF | 포함. `User.birthDate Date?` M8에서 신규 추가 |
| 나이대별 AGGREGATE/PARTNER | **'나이미상' 행으로 별도 표기**. 합계에는 포함 |
| 소분류 단위 | **leaf 단위** (세목 있으면 세목, 없으면 소) |
| BI 구현 방식 | 외부 BI 아닌 **자체 React 차트** (`recharts` 기 설치) |
| 회원 대시보드 | 별도 화면 (`MemberDashboard.tsx`). 실적 BI(`BiDashboard.tsx`)와 분리 |
| 지도 시각화 | M8엔 행정동 단위 카운트(라이브러리 불요). 좌표 점 지도는 M8.5 |
| 연도별 archive | 사이드바의 2023/2024/2025 메뉴는 **기간 필터로 흡수** |

### 운영 분류 ↔ RecordType 매핑

KPI/시트/차트 모두 이 표를 기준으로 집계.

| 운영 분류 | RecordType | 실인원(uniquePeople) | 연인원(totalPeople) |
|---|---|---|---|
| **개별** | INDIVIDUAL, ATTENDANCE | `COUNT(DISTINCT clientId)` | `COUNT(*)` |
| **대량** | AGGREGATE | `COUNT(*)` (행 수 = 사업 진행 회수) | `SUM(freeMale + freeFemale + paidMale + paidFemale + extraValues 숫자합)` |
| **대량** | PARTNER | `COUNT(DISTINCT partnerId)` | `SUM(headCount)` |
| **직원** (별도 KPI) | STAFF | `COUNT(DISTINCT participantUserId)` | `COUNT(*)` |

**합산 규칙**: 한 사업에 여러 그룹 섞이면 그룹별 계산 후 단순 합산. 그룹 내 distinct만 적용(개별-대량 간 중복 제거 불가).

### 시트 표 5종 — 화면·라우트 매핑

**1·2·3. 대분류/중분류/소분류 (공통)**
- 라우트: `GET /api/reports/category-summary?level=1|2|leaf&from&to[&parentId]`
- 컴포넌트: `admin/CategorySummaryReport.tsx` (level/leaf 분기)
- 응답 컬럼(시트 1:1): `name, plannedTotal, sessionCount, freeMale, freeFemale, paidMale, paidFemale, registeredTotal, freeMaleTotal, freeFemaleTotal, paidMaleTotal, paidFemaleTotal, totalPeople, achievementRate?, note`
- 집계 공식:
  - `plannedTotal`: `SUM(Goal.targetTotalPeople)` for leaf descendants (M6 Goal 의존)
  - `sessionCount`: `COUNT(DISTINCT (date, session))` of PerformanceRecord WHERE category descendant
  - 무료실인원 남/여: `COUNT(DISTINCT clientId)` GROUP BY ClientProfile.gender, isPaid=false (개별 그룹)
  - 무료연인원 남/여: 개별=`COUNT(*)` GROUP BY gender, 대량 AGGREGATE=`SUM(freeMaleCount)/SUM(freeFemaleCount)`, PARTNER는 성별 분리 불가 → 합계 칸에만 가산
  - `totalPeople`: 위 4칸 + PARTNER headCount 합

**4·5. 나이대별 (공통)**
- 라우트: `GET /api/reports/age-bucket-summary?categoryId=&from&to`
- 컴포넌트: `admin/AgeBucketReport.tsx` (categoryId가 level=2면 중, leaf면 소)
- 나이대 정의: `to` 기준 만 나이 → 0~9=0대, 10~19=10대, ..., 90+=90대 이상 + **나이미상**(AGGREGATE/PARTNER)
- 응답: 11행(10개 나이대 + 나이미상) × 시트 5종 컬럼(계획·횟수 제외)
- 데이터 소스: 개별은 `Client.profile.birthDate`, STAFF는 `User.birthDate`, 그 외는 '나이미상'

### 회원 대시보드 (D) 상세

- 라우트:
  - `GET /api/members/kpi` → `{ totalCount, activeCount, closedCount }`
  - `GET /api/members/distribution?dimension=gender|ageBucket|incomeBracket[&stackBy=gender|incomeBracket]`
  - `GET /api/members/by-district` (M8 — 1차안)
  - `GET /api/members/locations` (M8.5 — 좌표 점, `ClientProfile.latitude/longitude` 도입 후)
- 컴포넌트: `admin/MemberDashboard.tsx` — KPI 카드 + 4개 도넛/막대 섹션 + 지역 지도
- 차트 라이브러리: `recharts` (도넛·막대·트리맵·라인 모두 지원). 지도는 M8.5 단계에서 라이브러리 선택(`react-leaflet`/`kakao-maps-sdk-react`/`@react-google-maps/api` 후보)

### Excel 내보내기

시트 그대로 결재용 산출물 필요 → `GET /api/reports/category-summary.xlsx` 등 .xlsx 응답. 라이브러리는 M8 진입 시 `exceljs` vs `xlsx` 중 결정.

### 권한·스코프 (BI 라우트)

기존 M3 헬퍼 + 신규 헬퍼 결합:
- `scopeCategoriesForRole(orgId, role, uid)` — instructor 시 담당 사업만
- `scopeTeamForRole(orgId, role, uid)` (신규) — teamLeader 시 자기 팀만, employee/instructor는 admin 정책에 따라
- `buildScopeFilter(req, { teamIds?, categoryIds? })` — 권한 스코프 + UI 다중선택 필터 결합

### 부하 대비

100기관 × 월 100만건 시나리오:
- M8 진입 시 `PerformanceRecord` 인덱스 3개 추가 (위 Prisma 표 참조)
- BI 쿼리는 raw SQL + 인덱스로 우선 가고, 부하 측정 후 view/마테리얼라이즈드 뷰 또는 Redis 캐시 도입
- `GET /api/bi/timeseries`는 granularity별 사전 집계 테이블 고려(M8 진입 후)

---

## 설계 결정

### 결정 1 — 4종 실적 모델 처리: **부분 통합**
- `PerformanceRecord` 단일 모델로 통합(프로그램/급식/방문 흡수).
- `CounselingRecord`는 별도 유지 (상담 내용·시간·후속조치 등 본질이 다름).
- 기존 `ProgramRecord`/`MealRecord`/`VisitRecord` 및 enum 일체 **drop**.

### 결정 2 — 관항목 트리 형태: **self-referential parentId + level + path**
- `parentId String?` (self FK)
- `level Int` (1~4)
- `path String` (예: `/대/중/소/세목`, materialized path)
- leaf 여부는 `isLeaf Bool` 플래그
- leaf만 실적 메타(`targetCount`, `targetUniquePeople`, `targetTotalPeople`, `isPaid`, `assignedUserIds`, `sessionLabels`)를 가짐
- 권고 이유: 4단계 강제하면서도 leaf 메타 확장·중간 노드 재배치·중복 검증 모두 쉬움

### 결정 3 — 회차(session) 필드: **정수 + leaf별 라벨 배열**
- `session Int @default(1)` — 데이터 모델에선 1부터 증가하는 정수
- leaf 카테고리에 `sessionLabels String[]` 옵션 (예: `["오전","오후"]`, `["1회차","2회차","3회차"]`)
- UI는 라벨로, DB는 정수로
- `UNIQUE(clientId, categoryId, date, session)` 제약으로 1일 다회 참여를 강제로 회차 분리

### 결정 4 — 폴리글랏 퍼시스턴스 (Firestore vs PostgreSQL)

플랫폼의 데이터는 기본적으로 **PostgreSQL**(Prisma + Cloud Run)에 둔다. Firestore는 **인증 토큰이 없는 외부 경로**라는 특수 사정 하나만 담당하며, 그 외 영역은 모두 Postgres에서 처리한다. M6 알림 같은 실시간성 요구는 별도 메커니즘(Postgres `Notification` + SSE/폴링 + FCM 푸시)으로 충족시키고, 분산 트랜잭션은 회피한다.

#### 1. PostgreSQL 담당 영역 (기본값)
- **핵심 역할**: 외래키 정합성, 트랜잭션, OLAP 집계, 감사 로그
- **해당 도메인 데이터**:
  - **도메인 마스터**: `Organization`, `User`, `Team`, `Client`/`ClientProfile`/`ClientDisability`, `Category`, `PartnerOrganization`, `AdminDistrict`·`DisabilityType`·`IncomeBracket`·`PartnerType` 마스터, `ProgramEnrollment`
  - **실적 데이터**: `PerformanceRecord`(5유형 통합), `CounselingRecord`
  - **운영일지·결재**: `DailyOperationLog`, `ApprovalStep`, `OperationLogTemplate`
  - **알림·공지·기기**: `Notification`, `UserDeviceToken`, `Announcement`, `AnnouncementRead` — `User`·`Organization` FK 정합성 유지를 위해 Postgres에 둔다. FCM은 발송 인프라로만 활용하고 토큰 자체는 Postgres가 SoT(source of truth).
  - **목표·KPI**: `Goal`, `TeamGoal`, `UserGoal`
  - **감사·보안**: `AuditLog`(M2/M5/M7 단계적 활성화)

#### 2. Firestore 담당 영역 (제한적)
- **핵심 역할**: 인증 토큰이 없는 외부 경로에서의 수신/임시 저장
- **해당 도메인 데이터**:
  - **도입 신청(`submitOrgApplication`)**: 비회원이 기관 가입을 신청하는 단계. Cloud Run API는 Firebase Auth 토큰을 요구하므로 미인증 사용자가 직접 쓸 수 있는 표면이 필요. Firestore 보안 규칙으로 `create only`만 허용, 읽기·승인은 인증된 superAdmin에게만 노출.
  - **승인 후 흐름**: 신청이 승인되면 Cloud Function이 Postgres에 `Organization`+초기 admin `User`를 생성하고, Firestore 문서는 `status=approved`로 마킹해 감사 흔적으로 보존.

> **Firestore에 두지 않는 항목 (의도적 제외)**
> - **실시간 알림**: Postgres `Notification` + SSE/폴링(M6) + FCM 푸시(M6). Firestore 실시간 리스너는 사용하지 않는다.
> - **디바이스 토큰**: `User` FK 정합성 + 기관 격리(`organizationId`) cascade를 위해 Postgres에 둔다.
> - **클라이언트 로컬 캐시·로그인 세션**: IndexedDB / localStorage / Service Worker Cache로 처리(PWA 오프라인성). Firestore는 캐시 계층이 아니다.
> - **차량 예약 등 기타 도메인**: 본 플랜의 범위 밖. 이전 차량운행(`vehicle-drive-log`) 프로젝트와 혼동 금지.

#### 3. Cloud Functions를 통한 동기화 (최소화)
- **유일한 사용처**: 도입 신청 승인 흐름. Firestore `applications/{id}` 문서가 `status=approved`로 갱신되면 trigger가 Postgres에 `Organization`+초기 `User`를 생성한다.
- **그 외 모든 비즈니스 트랜잭션**은 Cloud Run + Postgres에서 동기로 처리하여 두 저장소 간 분산 트랜잭션·보상 트랜잭션 문제를 피한다. 결재 승인 → 알림 발송 → 감사 로그는 단일 Postgres 트랜잭션 내에서 일관되게 기록한 뒤, FCM 푸시만 트랜잭션 외부에서 best-effort로 발송(실패 시 인앱 알림 row는 남아 있음).

---

## Prisma 스키마 변경

수정 대상: [api/prisma/schema.prisma](api/prisma/schema.prisma)

### 신규/수정

| 모델 | 처리 | 핵심 필드 |
|---|---|---|
| `UserRole` enum | 확장 | superAdmin, admin, **teamLeader**, employee, **instructor** |
| `Organization` 확장 (M1 보강) | 확장 | **`clientNumberPolicy ClientNumberPolicy @default(AUTO)`** (enum: AUTO/MANUAL/HYBRID/HIDDEN — UI 노출·입력 정책), ~~`categoryLevelCount Int @default(4)`~~ (2026-05-25 폐기 → `CategoryYearPolicy`로 이전), **`clientExtraFieldsDef Json?`** (이용자 프로필 커스텀 필드 정의, 2026-05-24) |
| **`CategoryYearPolicy`** | 신규 (2026-05-25) | id, organizationId, fiscalYear, levelLabels(String[], 1~5개, 항목 길이=단계 수), `@@unique([organizationId, fiscalYear])`. 같은 기관도 년도마다 단계 수·단계명 자유 변경 |
| `Category` `fiscalYear` | 추가 (2026-05-25) | `fiscalYear Int` — 회계연도. UNIQUE를 `(orgId, fiscalYear, path)`로 갱신. 같은 사업명이 년도마다 별도 row로 공존 |
| `Category.allowNonAssigneeInput` | 추가 (2026-05-25) | Bool @default(false) — true면 담당자 외 instructor도 입력 가능 |
| `ClientProfile.extraValues` | 추가 (2026-05-24) | Json? — `Organization.clientExtraFieldsDef`의 key를 사용, 정의 외 key·타입 불일치는 API에서 거름 |
| `ClientNumberPolicy` enum | 신규 (M1) | AUTO / MANUAL / HYBRID / HIDDEN |
| `User` | 확장 | `teamId String?`, `phone String?` 추가. **M3 직후 보강 TODO (#24)**: `status EmploymentStatus @default(active)` 추가 후 Firestore `users.status` 의존 제거. 4종 enum(`active`/`onLeave`/`resigned`/`disabled`)은 현재 `src/types/user.ts`에만 존재 |
| `Team` | 신규 | id, organizationId, name, leaderId(User FK?), `@@unique([organizationId, name])` |
| **`Category`** (모델) | 신규 | id, organizationId, parentId?, level, path, name, isLeaf, **isInternal Bool @default(false)**, targetCount?, targetUniquePeople?, targetTotalPeople?, isPaid?, assignedUserIds(String[]), sessionLabels(String[]), **extraFieldsDef(Json?)** — `[{ key, label, type: "int"\|"decimal"\|"string", required: bool }]`, isActive, `@@unique([organizationId, path])`. ⚠ 모델명 변경: 기존 `enum ProgramCategory`와 Prisma 네임스페이스 충돌 회피. 라우트(`/api/categories`)·컴포넌트(`CategoryTreeManager`)와도 일관. 기존 enum은 M3에서 `Program` 모델과 함께 drop |
| `Client` | 신규 | id, organizationId, clientNumber(8자리 영숫자, 시스템 랜덤 생성 또는 수동 — `Organization.clientNumberPolicy`에 따름), name, status(active/closed), closedAt?, closureReason?, `@@unique([organizationId, clientNumber])`. 발급 시 충돌 검사·재시도 로직 필수. ⚠ `closedByUserId`/`reactivatedAt`/`reactivatedByUserId`는 M1 보강에서 **drop** — `ClientStatusChange` 이력으로 이전 |
| **`ClientStatusChange`** | 신규 (M1 보강) | id, clientId(FK), organizationId, action(enum `close`/`reactivate`), reason?(VarChar 200), userId?(FK, actor), createdAt. `@@index([clientId, createdAt])`, `@@index([organizationId, createdAt])`. 종결·재활성화 시계열 누적. `Client.status`/`closedAt`은 "현재 상태" 캐시 역할만 유지 |
| `ClientProfile` | 신규 | clientId(PK·1:1 FK), gender, birthDate, phone, address, adminDistrictId?, incomeBracketId?, hasDisability(Bool), note. ⚠ `disabilityTypeId?` 제거 — 다중 장애를 위해 별도 조인 테이블 사용 |
| **`ClientDisability`** | 신규 (M1) | clientId(FK), disabilityTypeId(FK), `@@id([clientId, disabilityTypeId])`. 1인 복수 장애 표현. 통계 집계 시 `COUNT(DISTINCT clientId)` 사용 강제 |
| `AdminDistrict` / `DisabilityType` / `IncomeBracket` / **`PartnerType`** | 신규 | id, organizationId, name (+ IncomeBracket은 `order Int`) — 4종 마스터 모두 동일 패턴. M3 직후 보강에서 `Team`도 동일 CRUD 패턴(`/api/master/teams`)으로 노출 → 사용자 시선엔 **5종 마스터** |
| **`PartnerOrganization`** | 신규 | id, organizationId, name, partnerTypeId(FK), contactName?, phone?, isActive, `@@unique([organizationId, name])` |
| `RecordType` enum | 신규 | INDIVIDUAL, ATTENDANCE, AGGREGATE, PARTNER, STAFF |
| **`ProgramEnrollment`** | 신규 | id, organizationId, categoryId(FK to leaf), clientId(FK), defaultIsPaid?(Bool), note?, registeredBy(User FK), createdAt, `@@unique([categoryId, clientId])`, `@@index([categoryId])`, `@@index([clientId])` |
| **`DailyOperationLog`** | 신규 (M2 모델만, M5 UI) | id, organizationId, categoryId, date, templateId(FK), customValues(Json — 템플릿 fieldsDef와 대조 검증), status(enum DRAFT/SUBMITTED/APPROVED/REJECTED), createdBy(User FK), `@@unique([categoryId, date])` |
| **`OperationLogTemplate`** | 신규 (M5 마스터) | id, organizationId, name, fieldsDef(Json — `[{key,label,type,required}]`), `@@unique([organizationId, name])` |
| **`Notification`** | 신규 (M6) | id, organizationId, userId(수신자 FK), type(enum), title, body, link?, isRead, createdAt |
| **`UserDeviceToken`** | 신규 (M6) | id, userId, fcmToken, platform, lastSeenAt |
| **`Announcement`** | 신규 (M6) | id, organizationId, title, body, targetType(enum ALL/TEAM/ROLE/CATEGORY/USER), targetIds(Json), startAt, endAt?, createdBy, photoUrls(String[]) |
| **`AnnouncementRead`** | 신규 (M6) | announcementId, userId, readAt, `@@unique([announcementId, userId])` |
| **`Goal`** | 신규 (M6) | id, organizationId, categoryId(FK to leaf), year, month?, targetCount?, targetUniquePeople?, targetTotalPeople?, `@@unique([categoryId, year, month])` |
| **`TeamGoal`** | 신규 (M6) | id, organizationId, teamId, year, month?, metric(enum), target, `@@unique([teamId, year, month, metric])` |
| **`UserGoal`** | 신규 (M6) | id, organizationId, userId, year, month?, metric(enum), target, `@@unique([userId, year, month, metric])` |
| `Category` 목표 필드 | M6에서 drop | `targetCount`, `targetUniquePeople`, `targetTotalPeople` 제거 → `Goal` 테이블로 이전. M6 마이그레이션 시 기존 값 자동 변환 |
| **`AuditLog`** | 신규 (M2/M5/M7 단계적) | id, organizationId, userId?, action(enum), resourceType, resourceId?, metadata(Json?), ipAddress?, userAgent?, createdAt, `@@index([organizationId, createdAt])`, `@@index([userId, createdAt])`. 월별 파티셔닝 권고 |
| `User.onboardingDismissed` | M7 추가 | Bool @default(false) — 사용자가 체크리스트 카드 닫음 표시 |
| **`ApprovalStep`** | 신규 (M5) | id, logId(FK), stepOrder(Int), requiredPosition(String), approverId(User FK?), status(WAITING/APPROVED/REJECTED), decidedAt?, note?, `@@index([logId, stepOrder])` |
| `User` 추가 필드 | M5 | `position String?` (영양사/담당/팀장/부장/관장 등 직급 — 시스템 role과 별도) |
| `User` 추가 필드 | M8 | `birthDate Date?` — STAFF 나이대 통계 산정용. 직원 등록·수정 폼에서 함께 입력 |
| `PerformanceRecord` 인덱스 추가 | M8 | BI 쿼리 부하 대비. `@@index([organizationId, date])`, `@@index([organizationId, categoryId, date])`, `@@index([organizationId, clientId])` |
| `Organization` 추가 필드 | M5 | `defaultApprovalChain Json?` ([{stepOrder, requiredPosition}] 배열) |
| `Category` 추가 필드 | M5 | `requiresOperationLog Bool @default(false)`, `approvalChainOverride Json?` |
| `PerformanceRecord` (통합) | 신규 | id, organizationId, categoryId(FK to leaf), date(Date), session(Int @default(1)), **recordType(RecordType)**, **clientId?(FK)**, **participantUserId?(FK)**, **partnerId?(FK)**, **headCount?(Int)**, **freeMaleCount?(Int)**, **freeFemaleCount?(Int)**, **paidMaleCount?(Int)**, **paidFemaleCount?(Int)**, **extraValues?(Json)**, isPaid?(Bool), createdBy(User FK), note?(String). 부분 UNIQUE 인덱스는 마이그레이션 SQL로 직접 정의 (Prisma `@@unique`로는 표현 불가) |
| `CounselingRecord` | 수정 | `clientCode` 제거 → `clientId String?`(FK, 익명 허용 위해 nullable) |
| `Program` / `ProgramRecord` / `MealRecord` / `VisitRecord` | **drop** | 기존 enum (`ProgramCategory`, `MealType`, `VisitServiceType`) 모두 제거 |

**부분 UNIQUE 인덱스 SQL** (마이그레이션에 직접 추가):
```sql
CREATE UNIQUE INDEX perf_individual_unique
  ON performance_records (client_id, category_id, date, session)
  WHERE record_type IN ('INDIVIDUAL', 'ATTENDANCE');

CREATE UNIQUE INDEX perf_partner_unique
  ON performance_records (partner_id, category_id, date, session)
  WHERE record_type = 'PARTNER';

CREATE UNIQUE INDEX perf_staff_unique
  ON performance_records (participant_user_id, category_id, date, session)
  WHERE record_type = 'STAFF';
-- AGGREGATE는 UNIQUE 없음
```

**DB CHECK 제약** (선택, 마이그레이션에 추가):
```sql
ALTER TABLE performance_records ADD CONSTRAINT perf_type_fields_check CHECK (
  (record_type IN ('INDIVIDUAL','ATTENDANCE') AND client_id IS NOT NULL) OR
  (record_type = 'AGGREGATE' AND client_id IS NULL AND participant_user_id IS NULL AND partner_id IS NULL) OR
  (record_type = 'PARTNER' AND partner_id IS NOT NULL AND head_count IS NOT NULL) OR
  (record_type = 'STAFF' AND participant_user_id IS NOT NULL)
);
```

모든 신규 모델 `organizationId` 필수 + `@@index([organizationId, ...])`.

---

## 마일스톤 (M1~M8)

> **MVP = M1~M4** (관항목 + 이용자 + 실적 입력 + 진척률). M5~M8은 Post-MVP.
> 각 마일스톤 상세 설계는 위의 인터뷰별 섹션(운영일지/알림·공지·목표/감사로그·온보딩/통계·BI)을 참조.

### M1 — 마스터 데이터 + 도메인 골격 (1.5~2주)
- **Prisma**: `Team`, `AdminDistrict`, `DisabilityType`, `IncomeBracket`, **`PartnerType`**, **`PartnerOrganization`**, `Category`(모델, `isInternal`·`extraFieldsDef` 포함, `extraFieldsDef`는 MVP `int`/`decimal`/`string` 3종 한정), `Client`(`clientNumber` 8자리 영숫자 자동 생성), `ClientProfile`, **`ClientDisability`**(조인 테이블) 추가. `User.teamId`·`User.phone` 컬럼 추가, `UserRole`에 `teamLeader`·`instructor` 추가(권한 매트릭스 활성은 M3·M5). 기존 모델 drop은 M3로 미루고 공존.
- **API**:
  - `GET /api/categories` (트리, level/path 정렬), `POST/PATCH/DELETE /api/categories`
  - `GET /api/categories/:id/progress?year=` (5유형별 분기 집계)
  - `GET/POST/PATCH/DELETE /api/clients`, `GET /api/clients/:id` (카드 정보 + `statusChanges` 이력 포함), `GET/PATCH /api/clients/:id/profile`
  - **`POST /api/clients/bulk/preview` + `POST /api/clients/bulk`** (M1 보강) — 엑셀 일괄 등록. 미리보기 단계에서 엑셀 내부 중복(이름+생년월일/전화 정확키 그룹) + DB와의 정확/유사 매칭 검출 → 직원이 행별로 `create`/`skip`/`updateExisting` 액션 결정 후 본 등록. 헬퍼: `api/src/lib/clientMatch.ts`(`exactMatchKey`/`hasMatchableContent`/`normalizePhone`/`birthDateToISO`)
  - **`POST /api/clients/:id/close` + `POST /api/clients/:id/reactivate`** — 호출 시 `ClientStatusChange` 행 자동 누적(actor=req.uid, reason)
  - `POST /api/clients/:id/disabilities`, `DELETE /api/clients/:id/disabilities/:typeId` (다중 장애 N:M)
  - `GET/POST/PATCH/DELETE /api/master/(districts|disability-types|income-brackets|partner-types|teams)` — M3 직후 보강에서 `teams` 5번째 마스터로 합류. CRUD 헬퍼는 4종과 동일 패턴
  - `GET /api/users` (관리자) / `POST /api/users` (본인 upsert) / `PATCH /api/users/:id` (이름·역할·팀 통합 수정) / `PATCH /api/users/:id/role` / `DELETE /api/users/:id` (super) — Firebase Custom Claims 동기화
  - **`GET/POST/PATCH/DELETE /api/partners`** (단체 마스터)
  - **`GET /api/organizations/me` + `PATCH /api/organizations/me`** (M1 보강) — 기관 정보(name/address/phone) + `clientNumberPolicy`/`categoryLevelCount` 정책 변경
  - **`api/src/lib/clientNumber.ts`**: `generateClientNumber()` — 8자리 영숫자(예: `K8M3-A2D9`) 랜덤 생성 + 기관별 UNIQUE 충돌 검사·재시도(최대 5회). `HIDDEN` 정책 시에도 내부적으로 발급(노출만 차단)
  - 모두 [api/src/routes/index.ts](api/src/routes/index.ts)에 등록
- **프론트**: `admin/CategoryTreeManager.tsx` (leaf 편집 시 isInternal·extraFieldsDef 정의 UI 포함, 타입은 `int`/`decimal`/`string`만, **`organization.categoryLevelCount`에 따라 3·4단계 분기**), `admin/ClientManager.tsx` 재작성(엑셀 일괄 등록 마법사 — 행별 매칭 미리보기·액션 토글), **`admin/ClientDetailPage.tsx`** (이용자 카드 + 다중 장애 칩 + **종결/재활성화 이력 타임라인**(`statusChanges`); M2 이후 사업별 참여 누적 + 참여 이력 섹션 활성화 — 시트의 '이용자1인 서비스현황' 화면 대체. `clientNumberPolicy=HIDDEN`이면 번호 칸 자동 숨김), `admin/MasterDataManager.tsx` **5탭**(districts/disability-types/income-brackets/partner-types/**teams**), **`admin/PartnerManager.tsx`**, **`admin/ClientNumberPolicySettings.tsx`** (M1 보강 — 4종 정책 토글 + 설명), **`admin/CategoryLevelPolicySettings.tsx`** (M1 보강 — 3/4단계 토글), **`hooks/useMyOrganization.ts`** (전역 정책 조회), **`admin/EmployeeManager.tsx` 재작성**(M3 직후 보강 — 검색·통계·재직상태·역할 변경·부서/팀 모달·휴직/복직 워크플로) + **`hooks/useEmployeeManager.ts`** 훅 추출.
- **검증**: Prisma Studio로 4단계 카테고리 + 이용자 + 단체 등록 → `GET /api/categories` 트리·`GET /api/partners` 목록 반환 확인. 이용자 행 클릭 → ClientDetailPage 진입, 카드 정보 표시.

### M2 — 5유형 실적 입력 + 명단·매트릭스 + 통합 모델 (2.5~3.5주)
- **Prisma**: `PerformanceRecord` 통합 모델 + `RecordType` enum + 부분 UNIQUE 인덱스 SQL + DB CHECK 제약. **`ProgramEnrollment` 추가**.
- **API**:
  - `GET /api/performance-records?categoryId&recordType&from&to` (유형별 필터 지원)
  - `POST /api/performance-records` (body의 `recordType`으로 분기, Zod 스키마도 유형별 분기)
  - `POST /api/performance-records/bulk` (ATTENDANCE 또는 STAFF, body: `{ categoryId, date, recordType, entries: [{ clientId|userId, session, isPaid }] }`)
  - `POST /api/performance-records/aggregate` (집계형 단건, 4칸 + extraValues 검증은 leaf의 `extraFieldsDef`와 대조)
  - `POST /api/performance-records/partner` (단체형 단건)
  - **`GET /api/enrollments?categoryId`**, **`POST /api/enrollments`** (bulk 지원), **`DELETE /api/enrollments/:id`**
  - **`GET /api/categories/:id/attendance-matrix?year&month`** (서버 집계: rows = 명단, cols = 1~31, cells = O/null, 일자별 합·이용자별 합 포함)
  - `CounselingRecord` 라우트 `clientCode` → `clientId` 전환
- **프론트**:
  - `employee/RecordTypeSelector.tsx` (5유형 토글, STAFF는 `isInternal=true` leaf에서만 활성)
  - `employee/AttendanceSheet.tsx` (clientId 모드 — INDIVIDUAL/ATTENDANCE 공용, **명단 기반 렌더**)
  - `employee/StaffAttendanceSheet.tsx` (userId 모드, AttendanceSheet 재사용)
  - `employee/AggregateRecordForm.tsx` (4칸 + leaf의 `extraFieldsDef` 기반 동적 폼)
  - `employee/PartnerRecordForm.tsx` (단체 선택 + headCount)
  - `employee/RecordSingleForm.tsx` (개별 1건)
  - **`admin/EnrollmentManager.tsx`** (사업별 명단 등록 — 사업 선택 → 이용자 검색·일괄 추가·제거)
  - **`admin/AttendanceMatrixView.tsx`** (사업 + 연·월 선택 → 매트릭스. 일자별·이용자별 총합, CSV 내보내기)
  - PWA 오프라인 큐 기존 skeleton 재사용
- **검증**:
  - INDIVIDUAL 중복 POST → 409 / AGGREGATE 같은 (category,date)에 N행 OK
  - 30명 일괄 → DB 30행
  - STAFF를 `isInternal=false` leaf에 POST → 400
  - AGGREGATE 입력 시 leaf에 없는 extraValues 키 → 400
  - 명단에 없는 이용자로 ATTENDANCE POST → 400 (또는 자동 enrollment 옵션에 따라 201 + enrollment 자동 생성)
  - 매트릭스 조회 → 명단 25명 × 31일 = 25×31 셀, 일자별 합·이용자별 합 정확

### M3 — 권한 3단계 (admin/employee/instructor) + 진척률 + 기존 모델 폐기 (1~1.5주)
- **전제**: 커밋 `d016ab1`(보안 픽스 8건)에서 강화된 `organizationId` 격리·권한 상승 방어·경로 조작 방지 헬퍼 위에 5역할 로직을 얹는다. 기존 미들웨어를 덮어쓰지 말고 확장.
- **Prisma**: `UserRole`에 `instructor` 추가. `Program/ProgramRecord/MealRecord/VisitRecord` drop 마이그레이션.
- **API**:
  - [api/src/middleware/auth.ts](api/src/middleware/auth.ts) `AuthenticatedRequest.role` enum 확장 (5종)
  - `requireRole(...roles)` 일반화 헬퍼 추가
  - `scopeCategoriesForRole(orgId, role, uid)` 헬퍼 — instructor 시 `assignedUserIds.has(uid)` 필터
  - `canEditRecord(record, req)` 헬퍼 — employee/instructor는 `createdBy=uid`만 통과
  - `computeProgress(categoryId, year)` 헬퍼 — 5유형별 분기 집계 (개별/출석부/직원=distinct, 집계=COUNT/SUM, 단체=distinct partnerId/SUM headCount), 합산
- **프론트**:
  - `admin/ProgressDashboard.tsx` (트리 + 진척률 바: 실인원·연인원·회수, 유형별 분해 보기)
  - `auth/RoleGuard.tsx` 5역할 확장
  - 강사 로그인 시 본인 담당 카테고리만 노출 (출석부에서도 자동 필터)
- **검증**: 강사 미담당 카테고리 진입 시 403. 진척률 = 유형별 합산 = 목표 대비. 한 사업에 INDIVIDUAL 10명 + AGGREGATE 3행 + PARTNER 2단체 → 실인원 = 10+3+2 = 15.

### M4 — CSV 임포트 + 종결 처리 + CSV 내보내기 (3~4일)
- **API**:
  - `POST /api/import/(categories|clients|users)` — multipart CSV, **dry-run 모드 필수**
  - `POST /api/clients/:id/close` (closureReason)
  - `GET /api/exports/performance.csv?from&to&categoryId`
- **프론트**:
  - CSV 업로드 UI는 **각 메뉴(EmployeeManager/CategoryTreeManager/ClientManager/PartnerManager)에 내장**. 중앙 통합 마법사(`CsvImportWizard.tsx`)는 폐기 — 메뉴별 컨텍스트 근접성과 ClientManager 기존 일괄 업로드와의 중복 해소를 위함. `importCategories`·`importUsers` API는 그대로 재사용.
  - `admin/ClientCloseModal.tsx`
- **검증**: CSV 100행 dry-run → 검증 → 실제 임포트 → DB 카운트 일치. 종결 후 신규 출석부엔 미노출, 과거 실적은 진척률 포함.

---

## Post-MVP 마일스톤 (M5~M8)

> M5~M8은 MVP(M1~M4) 완료 후 진행. teamLeader 권한 활성·PDF/Excel 보고서·일일 출석표 자동 집계 등은 각 마일스톤에 흡수됨.

### M5 — 운영일지 + 결재 워크플로 + teamLeader 권한 (2.5~3주)

> 상세 설계: 위 [운영일지(DailyOperationLog) + 결재 워크플로 (4차 인터뷰)](#운영일지dailyoperationlog--결재-워크플로-4차-인터뷰) 섹션 참조.

- **Prisma**: `OperationLogTemplate`, `ApprovalStep` 신규. `DailyOperationLog`는 M2 모델에 `templateId/customValues/status/createdBy` 활성화. `User.position`, `Organization.defaultApprovalChain`, `Category.requiresOperationLog/approvalChainOverride` 추가. `UserRole.teamLeader` 활성(M1 Team 모델 위에 권한 매트릭스 확장).
- **API**:
  - `GET/POST/PATCH/DELETE /api/operation-logs?categoryId&from&to`
  - `POST /api/operation-logs/:id/submit|approve|reject`
  - `GET/POST/PATCH/DELETE /api/operation-log-templates`
  - `POST /api/uploads/photo` (Cloud Storage 업로드, jpg/png mime·용량 검증)
  - `teamLeader` 스코프: `scopeTeamForRole(orgId, role, uid)` 헬퍼 — 자기 팀 데이터만
- **프론트**: `OperationLogTemplateManager`, `DailyOperationLogForm`(템플릿 fieldsDef 기반 동적 폼 + 자동 집계 표시), `DailyOperationLogReport`(PDF 출력), `ApprovalQueue`, `ApprovalChainSettings`, `PhotoUploader`, `DynamicFormRenderer`(집계 `extraFieldsDef`와 공용).
- **감사 로그 단계**: 쓰기(CREATE/UPDATE/DELETE/APPROVE/REJECT)는 M2부터 켜져 있고, **M5에 PII_VIEW 추가**(ClientProfile 조회 시 명시 기록).
- **검증**: 결재 SUBMITTED → 1단계 결재자 인앱 알림(M6 활성 전엔 DB row만 적재). 반려 후 재제출 흐름. 운영일지가 핵심인 사업(밑반찬·경로식당)부터 활성화.

### M6 — 알림·공지·목표 (2~2.5주)

> 상세 설계: 위 [알림·공지·목표 관리 (5차 인터뷰)](#알림공지목표-관리-5차-인터뷰) 섹션 참조.

- **Prisma**: `Notification`, `UserDeviceToken`, `Announcement`, `AnnouncementRead`, `Goal`, `TeamGoal`, `UserGoal` 신규. `Category`의 `targetCount/targetUniquePeople/targetTotalPeople` **drop** → `Goal` 테이블로 이전 (마이그레이션 시 기존 값 자동 변환, year 컬럼은 마이그레이션 실행 연도로 채움).
- **API**:
  - `GET /api/notifications`, `POST /api/notifications/:id/read`, `POST /api/notifications/read-all`
  - `POST /api/device-tokens`
  - `GET/POST/PATCH/DELETE /api/announcements`, `GET /api/announcements/me`, `POST /api/announcements/:id/read`
  - `GET/POST/PATCH/DELETE /api/goals?categoryId&year&month`, `/api/team-goals`, `/api/user-goals`
  - `GET /api/dashboard/me` — 본인 KPI 진척률 종합
- **인프라**: Firebase Cloud Messaging 설정 + Service Worker 푸시 수신. `sendNotification(userId, type, payload)` 헬퍼(DB insert + FCM 전송).
- **프론트**: `NotificationBell`, `NotificationListPage`, `AnnouncementManager`, `AnnouncementBanner`, `GoalManager`(사업·팀·직원 3탭), `MyKpiDashboard`, `PushPermissionPrompt`.
- **검증**: 결재 SUBMITTED → 1단계 결재자에게 인앱+푸시 동시. 공지 ALL → 전 직원 알림 수신. 월말 cron으로 목표 임계 미달 알림. `Category.targetCount` 제거 후 M3 `computeProgress`가 `Goal` 테이블 참조로 자동 전환.

### M7 — 감사로그 + 온보딩 체크리스트 (1.5~2주)

> 상세 설계: 위 [감사 로그·온보딩 (6차 인터뷰)](#감사-로그온보딩-6차-인터뷰) 섹션 참조.

- **Prisma**: `AuditLog`(M2에 쓰기·M5에 PII_VIEW가 이미 켜져 있으므로 이번엔 **일반 READ 전수 활성화**). `User.onboardingDismissed Bool @default(false)` 추가.
- **미들웨어**: Express `audit(req, action, resourceType, resourceId, metadata?)` 헬퍼 일괄 적용. READ는 응답 직전 자동 기록(성능 모니터링하며 점진 활성).
- **API**:
  - `GET /api/audit-logs?from&to&userId&action&resourceType` (페이지네이션 필수, CSV 내보내기)
  - `GET /api/onboarding/status`, `POST /api/onboarding/dismiss`
- **프론트**: `AuditLogViewer`(superAdmin·admin 전용), `OnboardingChecklist`(대시보드 상단 카드, 8단계 derived 상태).
- **운영**: 큰 부하 → 월별 파티셔닝 권고 / 또는 별도 시계열 DB(BigQuery·CloudSQL 별도 인스턴스) 고려. MVP는 같은 Postgres에서 시작 후 부하 측정.
- **검증**: 100건 쓰기 → AuditLog 100행. ClientProfile 조회 1회 → PII_VIEW 1행. 신규 기관 첫 로그인 시 체크리스트 0/8 → 항목 완료할 때마다 비율 갱신.

### M8 — 통계·BI 모듈 (2.5~3주)

7차 인터뷰에서 사용자가 시트로 운영 중인 통계 화면 묶음(시트 표 5종 + 이용자1인 + Looker Studio 추정 BI 대시보드 + 회원 마스터 대시보드)을 시스템에 자체 구현하기로 함. 상세는 아래 [통계·BI 모듈 (7차 인터뷰)](#통계bi-모듈-7차-인터뷰) 섹션 참조.

- **Prisma**:
  - `User.birthDate Date?` 추가 — STAFF 나이대 산정용
  - `PerformanceRecord` 인덱스 3개 추가 — BI 쿼리 부하 대비
- **API**:
  - **`api/src/routes/reports.ts`** (시트 표 5종):
    - `GET /api/reports/category-summary?level=1|2|leaf&from&to[&parentId]`
    - `GET /api/reports/age-bucket-summary?categoryId&from&to`
    - `GET /api/reports/category-summary.xlsx` (Excel 내보내기)
  - **`api/src/routes/bi.ts`** (실적 BI, PerformanceRecord 기반):
    - `GET /api/bi/kpi?from&to&teamIds&categoryIds` → `{ uniquePeople, individualTotal, bulkTotal, staffTotal }`
    - `GET /api/bi/clients/distribution?dimension=gender|ageBucket|paid|incomeBracket&from&to&...`
    - `GET /api/bi/categories/distribution?group=individual|bulk&metric=totalPeople|uniquePeople&from&to&...`
    - `GET /api/bi/timeseries?granularity=day|week|month&from&to&...`
  - **`api/src/routes/members.ts`** (회원 대시보드, Client 마스터 기반):
    - `GET /api/members/kpi` → `{ totalCount, activeCount, closedCount }`
    - `GET /api/members/distribution?dimension=gender|ageBucket|incomeBracket[&stackBy=gender|incomeBracket]`
    - `GET /api/members/by-district` → 행정동별 카운트 (1차안)
    - `GET /api/members/locations` (M8.5) → 좌표 점 분포 (좌표 컬럼 도입 후)
  - 모두 [api/src/routes/index.ts](api/src/routes/index.ts)에 등록
  - **`api/src/lib/aggregation.ts`** 신규: `computeAgeBucket(birthDate, refDate)`, `computeRecordTypeGroup(rt)`, `buildScopeFilter(req, filters)`
- **프론트**:
  - `admin/CategorySummaryReport.tsx` — 시트 표 1·2·3 공용 (level/leaf 분기, 소분류는 막대그래프 + 달성율)
  - `admin/AgeBucketReport.tsx` — 시트 표 4·5 공용 (카테고리 1개 선택 → 0대~90대 이상 + 나이미상 11행)
  - `admin/BiDashboard.tsx` — 실적 BI 메인 (KPI 4종 + 4축 분포 + 사업별 표·트리맵·시계열 + 대량 별도 섹션)
  - `admin/MemberDashboard.tsx` — 회원 마스터 대시보드 (회원수 KPI + 성별·나이대·소득 분포 + 지역 분포)
  - `common/charts/` 신규: `DonutChart.tsx`, `StackedBarChart.tsx`, `Treemap.tsx`, `TimeseriesLine.tsx`, `DistrictMap.tsx`(M8), `LocationScatterMap.tsx`(M8.5)
  - `AdminLayout`에 메뉴 추가: "통계 > 보고서(시트형) / 실적 BI / 회원 대시보드"
- **권한**: `scopeCategoriesForRole` + 신규 `scopeTeamForRole`을 모든 BI 라우트 진입점에 적용. teamLeader는 자기 팀 데이터만, instructor는 담당 사업·참여자만, employee는 admin 정책에 따라.
- **검증**:
  - 시트 5종 표가 동일 기간·동일 데이터에서 시트와 합계 일치
  - 나이대별 화면에서 AGGREGATE/PARTNER가 '나이미상' 행에 표시, 전체 합계 = 다른 나이대 합 + 나이미상
  - KPI 카드: 사업 X에 INDIVIDUAL 10, ATTENDANCE 20, AGGREGATE 5(연인원 sum 150), PARTNER 3(headCount 50) → 실인원 ~10명, 개별 연인원 30, 대량 연인원 200, STAFF 0
  - 트리맵 클릭 → 해당 사업 상세 화면 또는 표 필터 자동 적용
  - teamLeader 로그인 → 다른 팀 데이터 사라짐, 본인 팀 KPI만
  - 회원 대시보드 회원수 = `COUNT(Client) WHERE organizationId = ...`
  - 부하 테스트(100기관 × 월 100만건 가정): BI 쿼리 응답 < 2s

---

## 디렉토리 / 파일 트리

### 신규
```
api/src/routes/
  categories.ts
  clients.ts
  master.ts            # districts/disability-types/income-brackets/partner-types
  partners.ts          # 단체 마스터
  performanceRecords.ts  # 5유형 분기 (POST에 recordType, /bulk, /aggregate, /partner)
  imports.ts
  exports.ts
  reports.ts           # M8 — 시트 표 5종 (category-summary, age-bucket-summary)
  bi.ts                # M8 — 실적 BI 차트 데이터 (PerformanceRecord 기반)
  members.ts           # M8 — 회원 대시보드 (Client 마스터 기반)
api/src/lib/
  scopeCategories.ts
  canEditRecord.ts
  computeProgress.ts   # 5유형별 진척률 합산
  csv.ts
  recordTypeSchemas.ts # 유형별 Zod 스키마
  aggregation.ts       # M8 — computeAgeBucket, computeRecordTypeGroup, buildScopeFilter

src/lib/api/
  categories.ts
  clients.ts
  master.ts
  partners.ts
  performanceRecords.ts
  imports.ts
  exports.ts
  reports.ts           # M8
  bi.ts                # M8
  members.ts           # M8
src/types/
  category.ts          # CategoryNode, CategoryLeafMeta, ExtraFieldDef
  client.ts
  master.ts            # AdminDistrict, DisabilityType, IncomeBracket, PartnerType
  partner.ts           # PartnerOrganization
  performance.ts       # PerformanceRecord, RecordType, 5유형별 폼 페이로드
  team.ts
  reports.ts           # M8 — CategorySummaryRow, AgeBucketRow, ParticipationHistoryItem
  bi.ts                # M8 — KpiSummary, DistributionRow, TimeseriesPoint
  members.ts           # M8 — MemberKpi, MemberDistribution, DistrictCount, MemberLocation
src/components/admin/
  CategoryTreeManager.tsx     # leaf 편집 시 isInternal·extraFieldsDef UI
  ClientDetailPage.tsx        # M1 — 이용자 카드(M1) + 사업별 누적·참여 이력(M2~) — 시트 '이용자1인' 대체
  MasterDataManager.tsx       # 4탭
  PartnerManager.tsx
  ProgressDashboard.tsx       # 유형별 분해 보기
  ClientCloseModal.tsx
  CategorySummaryReport.tsx   # M8 — 시트 표 1·2·3 공용
  AgeBucketReport.tsx         # M8 — 시트 표 4·5 공용
  BiDashboard.tsx             # M8 — 실적 BI 메인
  MemberDashboard.tsx         # M8 — 회원 마스터 대시보드
src/components/employee/
  RecordTypeSelector.tsx      # 5유형 토글
  AttendanceSheet.tsx         # INDIVIDUAL/ATTENDANCE 공용
  StaffAttendanceSheet.tsx
  AggregateRecordForm.tsx     # 4칸 + extraFieldsDef 동적 렌더
  PartnerRecordForm.tsx
  RecordSingleForm.tsx
  CategoryPickerMobile.tsx
src/components/common/
  CategoryTreeView.tsx
  DynamicExtraFields.tsx      # extraFieldsDef 기반 폼 렌더 (집계형 공용)
src/components/common/charts/   # M8 — recharts 래퍼 모음
  DonutChart.tsx
  StackedBarChart.tsx
  Treemap.tsx
  TimeseriesLine.tsx
  DistrictMap.tsx             # M8 — 행정동 막대/SVG Choropleth
  LocationScatterMap.tsx      # M8.5 — 좌표 점 지도 (라이브러리 결정 후)
```

### 재작성·통합
- [src/components/admin/ClientManager.tsx](src/components/admin/ClientManager.tsx) — 목업 → 실제 API 연결
- [src/components/admin/ProgramManager.tsx](src/components/admin/ProgramManager.tsx) → `CategoryTreeManager.tsx`로 흡수 후 삭제
- [src/components/admin/RecordsDashboard.tsx](src/components/admin/RecordsDashboard.tsx) + [src/components/admin/PerformanceDashboard.tsx](src/components/admin/PerformanceDashboard.tsx) → `ProgressDashboard.tsx`로 통합
- [src/types/records.ts](src/types/records.ts) → `performance.ts`로 분리, `ProgramCategory` enum 삭제, `CounselingRecord.clientCode` → `clientId`
- [api/src/middleware/auth.ts](api/src/middleware/auth.ts) → role 5종 확장 + `requireRole(...)` 헬퍼

### 폐기
- [api/src/routes/programs.ts](api/src/routes/programs.ts), `meals.ts`, `visits.ts` (counseling.ts는 유지)
- `src/lib/api/programs.ts`, `meals.ts`, `visits.ts`
- [api/src/routes/index.ts](api/src/routes/index.ts)에서 위 3개 등록 라인 제거 + 신규 라우터 6개 + M8 신규 3개(reports/bi/members) 등록

---

## 재사용할 기존 자산
- `src/lib/api/client.ts`의 `apiFetch<T>` / `ApiError` — 전체 신규 API 클라이언트가 동일 래퍼 사용
- [src/lib/api/index.ts](src/lib/api/index.ts) barrel 패턴
- [api/src/middleware/auth.ts](api/src/middleware/auth.ts) `authenticate` 미들웨어 + `organizationId` 주입
- `api/src/lib/prisma.ts` 싱글톤
- 기존 라우트의 Zod 검증 패턴 (예: [api/src/routes/counseling.ts](api/src/routes/counseling.ts))
- `react-hot-toast`, Sentry, 다크모드, [src/components/admin/AdminLayout.tsx](src/components/admin/AdminLayout.tsx) / [src/components/employee/EmployeeLayout.tsx](src/components/employee/EmployeeLayout.tsx)
- PWA·오프라인 큐 skeleton

---

## 권한 매트릭스

C=Create, R=Read, U=Update, D=Delete, R*=본인 작성분만, R†=담당 사업만

| 역할 | Client | ClientProfile | PerformanceRecord | Category | Master | Partner | Team | User | OperationLog | Announcement | Goal/TeamGoal/UserGoal | Report/BI (M8) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| superAdmin | CRUD(전기관) | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | R (전기관) |
| admin | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRUD | CRU(자기관) | CRUD | CRUD | CRUD | R (자기관 전체) |
| teamLeader (M5) | CRUD | R | CRUD(자기 팀원 작성분) | R | R | R | R(자기 팀) | R(자기 팀) | CRUD(팀 사업), 결재(자기 단계) | R + C(팀 대상) | R + C(TeamGoal: 자기 팀) | R (자기 팀 스코프) |
| employee | CRU | R | C·R / U·D는 본인 작성분만 | R | R | R | R | R(본인) | C·R / U는 본인 작성분, 결재(자기 단계) | R(대상자) | R(본인·자기 팀·담당 사업) | R (admin 정책에 따라) |
| instructor | R†(담당 사업 참여자만) | — | CRUD(담당 사업만, 본인 작성분 U·D) | R† | — | R | — | R(본인) | — (운영일지 미사용) | R(대상자) | R(담당 사업 + 본인) | R†(담당 사업만) |

구현: `canEditRecord(record, req)`, `scopeCategoriesForRole(orgId, role, uid)`, `scopeTeamForRole(orgId, role, uid)`(M8 신규) 세 헬퍼가 모든 라우트에서 호출.

---

## 검증 시나리오 (MVP 종료 E2E)

1. **관리자 온보딩** — admin 로그인 → 마스터(행정동·단체유형 각 3개) 등록 → 카테고리 트리 대→중→소→세 4레벨 leaf 3개(개별형/집계형/내부 STAFF형) 생성, 집계형 leaf에 extraFieldsDef로 "후원금액(decimal)" 칸 추가 → 이용자 30명·단체 5개 CSV 임포트 → DB 카운트 일치.
2. **출석부 일괄(ATTENDANCE)** — employee 로그인 → 개별형 leaf 선택 → 이용자 25명 체크 → 저장 → 25행. 같은 (client, category, date, session) 재제출 → 409.
3. **집계형(AGGREGATE)** — 같은 사업·같은 날짜에 행 4개 입력(서로 다른 무료남/여 값, 후원금액 칸 포함). UNIQUE 위반 없이 4행 저장. 진척률 = 실인원 자리에 4.
4. **단체형(PARTNER)** — 단체 2개에 각각 headCount 입력 → 2행. 같은 (partner, category, date, session) 재제출 → 409.
5. **직원형(STAFF) + 격리** — `isInternal=true` leaf에 직원 5명 출석부 일괄 → 5행. 같은 입력을 `isInternal=false` leaf에 시도 → 400.
6. **강사 권한** — instructor A(카테고리 X 담당) 로그인 → 카테고리 Y 진입 시 빈 목록/403. X에 본인 입력 후 instructor B 로그인 → 그 행 U·D 불가, R 가능.
7. **이용자 종결** — admin이 이용자 종결 → 오늘 날짜 출석부 미노출. 종결일 이전 실적은 진척률·목록에 그대로.
8. **혼합 진척률** — 카테고리에 INDIVIDUAL 10명 + AGGREGATE 3행 + PARTNER 2단체(headCount 합 50) → `GET /categories/X/progress?year=2026` → 실인원 = 10+3+2 = 15, 연인원 = 10+(집계 sum)+50.

### M8 검증 (통계·BI 모듈 E2E)

9. **시트 표 5종 일치** — 동일 기간·동일 데이터에서 `GET /api/reports/category-summary?level=1` 응답 합계가 시트 `대분류실적확인` 탭 합계와 일치. level=2·leaf도 동일.
10. **나이대별 '나이미상'** — 사업 X에 INDIVIDUAL 10명(50대 4·60대 6) + AGGREGATE 2행 → 나이대 표: 50대 4, 60대 6, 나이미상 2, 합계 12.
11. **KPI 분리** — 사업 X에 INDIVIDUAL 10, ATTENDANCE 20, AGGREGATE 5(연인원 sum 150), PARTNER 3(headCount 50), STAFF 0 → KPI: 실인원 ~10, 개별 연인원 30, 대량 연인원 200, STAFF 연인원 0.
12. **회원 대시보드** — 회원수 = `COUNT(Client) WHERE organizationId`. 실적 0인 회원도 카운트(실적 BI와 차이).
13. **teamLeader 스코프** — teamLeader 로그인 → BI 대시보드에 본인 팀이 입력한 데이터만 집계. 다른 팀 데이터는 0.
14. **지도 1차안** — `GET /api/members/by-district` 응답이 회원의 행정동별 카운트와 일치. 합계 = 전체 회원수 - 행정동 미지정자 수.

---

## 진행 상태

> 마일스톤 시작·종료 시점에 이 표를 갱신한다. 변경 이력은 아래 별도 섹션.

| 단계 | 상태 | 시작 | 종료 | 비고 |
|---|---|---|---|---|
| M0 — 보일러플레이트 | ✅ 완료 | — | 2026-05-22 | Cloud Run + Prisma + Firebase Auth + Sentry 셋업, 4종 실적 모델(드롭 예정) 존재 |
| M1 — 마스터 데이터 + 도메인 골격 | 🟢 코드 완료 (검증 대기) | 2026-05-23 | 2026-05-23 | Prisma 11개 모델 + 마이그레이션 + 4개 도메인 라우트·UI 완료 (마스터 데이터·이용자·사업 트리·단체). **M1 보강**: 기관 정책 2종(`clientNumberPolicy` 4종·`categoryLevelCount` 3/4), 이용자 일괄 등록·미리보기(엑셀, 매칭 헬퍼 `clientMatch.ts`), 종결/재활성화 이력 누적(`ClientStatusChange`로 마지막-actor 컬럼 대체), `/api/organizations/me` GET·PATCH, `useMyOrganization` 훅. **M3 직후 추가 보강**: 마스터 데이터 5번째 탭으로 `teams` 합류(/api/master/teams CRUD), 직원 관리 화면 재작성(`EmployeeManager` + `useEmployeeManager` 훅, 4단계 `EmploymentStatus`(active/onLeave/resigned/disabled), 통합 PATCH `/api/users/:id`, Firebase Custom Claims 동기화). **2026-05-24 보강**: 이용자 프로필 커스텀 필드(`Organization.clientExtraFieldsDef` + `ClientProfile.extraValues`) 추가 — 기관마다 다른 인구통계 항목(직업·세대유형·복지카드 등)을 자유 정의. `ClientExtraFieldsSettings.tsx` UI. **2026-05-25 대규모 변경**: `Organization.categoryLevelCount` 단일 정수 정책 폐기 → **`CategoryYearPolicy` 모델로 회계연도별 단계·라벨 커스터마이즈**(1~5단계 + 단계명 자유). `Category`에 `fiscalYear` 컬럼 도입(기존 데이터 2026 백필), UNIQUE/인덱스를 `(orgId, fiscalYear, path)`로 갱신. `useFiscalYear` 훅 + `lib/fiscalYear.ts`, 사이드바·페이지에 회계연도 선택기, `/api/categories/copy-from-year`(전년도 복사) 라우트. leaf 메타 일부(`sessionLabels`·`assignedUserIds`·`extraFieldsDef`)는 M2에서 활성화 |
| M2 — 5유형 실적 입력 + 명단·매트릭스 + 통합 모델 | 🟢 핵심 코드 완료 (검증 대기) | 2026-05-23 | 2026-05-23 | `PerformanceRecord` 통합 모델·5유형 라우트(`/`·`/bulk`)·`ProgramEnrollment`·매트릭스·`/api/categories/:id/attendance-matrix` + 프론트 RecordEntryPage(5유형 토글)·EnrollmentManager(명단 + 매트릭스) 완료. `DailyOperationLog`·`AuditLog`는 미적용 (각각 M5·M7). `CounselingRecord` clientCode→clientId 전환 미진행. **2026-05-24~25 보강**: `BulkAggregateEntryPage.tsx` — AGGREGATE 다중 행 일괄 입력 페이지(최대 500행, 사이드바 메뉴 `/admin/bulk-records`), `POST /api/performance-records/bulk-aggregate` 추가. `CategoryBulkRegisterModal.tsx`·`RecordBulkUploadModal.tsx`·`ClientBulkRegisterModal.tsx` 일괄 등록 UI 정비. `/admin/clients/:id`로 ClientDetailPage 라우팅(시트 '이용자1인 서비스현황' 흡수 진입점). **2026-05-28 보강**: 실적 일괄 업로드/등록 3유형 지원 — `RecordBulkUploadModal`을 이용자 일괄 업로드 UX(3단계)로 재작성, 유형 토글(개별/인원·건수/단체) + 유형별 템플릿. 식별 컬럼을 사업경로 → 세부사업명(leaf name)으로 전환. 인라인 표 입력 `RecordBulkRegisterModal` 신설. 백엔드 `/bulk-individual`(이용자번호/이름+생년월일 매칭)·`/bulk-partner` 라우트 추가. |
| M3 — 권한 3단계 + 진척률 + 기존 모델 폐기 | 🟢 코드 완료 (검증 대기) | 2026-05-23 | 2026-05-23 | `instructor` 활성 (스코프·`canEditRecord`), `requireRole`·`scopeCategoriesForRole`·`computeProgress` 헬퍼, `/api/categories/:id/progress`, `ProgressDashboard.tsx`. 기존 4종 모델 `Program/ProgramRecord/MealRecord/VisitRecord` drop 완료, `CounselingRecord.clientCode → clientId` 전환. `teamLeader`는 M5에 권한 매트릭스 활성. **2026-05-25 보강**: `Category.allowNonAssigneeInput` 추가(2026-05-26 폐기) — instructor 비담당 입력 허용 토글. **2026-05-26 재설계**: `allowNonAssigneeInput` 폐기 → `Category.assignedTeamIds` 도입. `scopeCategoriesForRole`는 `assignedUserIds.has(uid)` OR 본인 팀이 `assignedTeamIds`에 포함 OR 둘 다 빈 배열일 때 통과. **2026-05-26 보강**: `User.adminPagePermissions` 도입 — 직원별 관리자 메뉴 페이지 권한(`none`/`read`/`write`) 세분화. `AdminLayout`·`useAuth`가 권한 맵으로 사이드바·라우트 필터링, `EmployeeManager`에 편집 UI. **2026-05-28 재설계**: `Category.isInternal` 폐기(STAFF 격리 제거) + `Category.instructorUserIds`(사업의 실제 강사 명단) 신설. `Organization.rolePermissionTemplates`(역할별 메뉴 기본값 템플릿) 추가. 권한(누가 입력) ≠ 강사(누가 진행) 의미 분리. 진척률/매트릭스 권한 검사가 `instructorUserIds`도 OR로 허용. **2026-05-28 사고 수습**: 신규 마이그레이션 3종이 Neon에서 `@@map` 매핑 오타로 실패 → 테이블명 수정 + `IF [NOT] EXISTS` 멱등화. **2026-05-28 M8 선행**: `ProgressDashboard.tsx` 삭제, `/admin/progress`를 `StatisticsDashboard.tsx`(3탭 통계 화면)로 교체. 백엔드 `/api/statistics/by-category·by-client·by-age`. |
| M4 — CSV 임포트 + 종결 + CSV 내보내기 | ⬜ 미착수 | | | **MVP 완료선** |
| M5 — 운영일지 + 결재 + teamLeader 권한 | ⬜ 미착수 | | | 사진 업로드, 동적 일지 서식, 5단계 결재. PII_VIEW 감사 활성. |
| M6 — 알림·공지·목표 | ⬜ 미착수 | | | FCM 푸시, `Goal/TeamGoal/UserGoal`로 목표 일원화. `Category.target*` drop. |
| M7 — 감사로그 + 온보딩 | ⬜ 미착수 | | | READ 전수 활성, `OnboardingChecklist`. |
| M8 — 통계·BI 모듈 | ⬜ 미착수 | | | 시트 표 5종 + 실적 BI + 회원 대시보드. `recharts` + `exceljs`/`xlsx` |
| M8.5 — 좌표 점 지도 | ⬜ 보류 | | | `ClientProfile.latitude/longitude` 도입 후. 라이브러리 미정. |

**현재 가정한 시작 상태**: 보일러플레이트 + 기존 4종 실적 모델(`Program`, `ProgramRecord`, `MealRecord`, `VisitRecord`) + 3단계 권한(`superAdmin`/`admin`/`employee`). `api/prisma/schema.prisma` 197줄, `src/types/records.ts` 113줄에서 출발.

---

## 변경 이력

| 일자 | 변경 | 사유 |
|---|---|---|
| 2026-05-22 | 1차 작성 (1~6차 인터뷰 결과 통합, M1~M4 MVP + M5~M7 상세) | 시트 기반 운영의 시스템화 갭 분석 후 도메인 모델 + MVP 플랜 확정 |
| 2026-05-22 | 7차 인터뷰 결과 통합 → M8(통계·BI 모듈) 추가 | 시트 1·통합통계 + 이용자1인 + Looker Studio 추정 BI + 회원 마스터 대시보드의 자체 React 구현 결정 |
| 2026-05-23 | 마일스톤 섹션 재구조화 — M5/M6/M7 정식 블록 추가, M8을 Post-MVP로 분리, "진행 상태·변경 이력" 섹션 신설, 인터뷰 요약표에 7차 행 추가, M3에 `d016ab1` 보안 픽스 헬퍼 재활용 명시, 의사결정 #21·#22 추가 | 전체 일관성 점검 후 갱신 |
| 2026-05-23 | 의사결정 5건 확정 — #1(clientNumber=8자리 영숫자 `K8M3-A2D9`), #4(teamLeader M5 미루기), #6(extraFieldsDef 3종), #21(Goal M1 임시→M6 이전 유지), 신규 #23(ClientProfile 다중 장애 → `ClientDisability` 조인 테이블). M1 마일스톤·Prisma 표·`api/src/lib/clientNumber.ts` 헬퍼 반영 | M1 진입 차단 의사결정 정리 |
| 2026-05-23 | M1 작업 시작 — 신규 모델 `ProgramCategory(모델)` → **`Category`** 명명 변경(기존 `enum ProgramCategory`와 Prisma 네임스페이스 충돌 회피). Prisma 스키마에 11개 모델 추가·검증, `clientNumber` 헬퍼 작성. 보일러플레이트의 `@google-cloud/connect-sessionstore` 가짜 의존성 제거(사용처 없음) | M1 진입 |
| 2026-05-23 | **개발 DB는 Neon 무료 클라우드**(`ap-southeast-1` 싱가포르)로 결정. 운영 배포 시점에 Cloud SQL로 전환. Neon에 마이그레이션 `20260523040114_m1_domain_expansion` 적용 완료 — 11개 테이블, 50개 인덱스/제약 생성 | 환경 셋업 |
| 2026-05-23 | **새 Firebase 프로젝트 `performance-management-e52ed` 생성** + 환경변수 교체. 차량운행 시절(`vehicle-drive-log`) 잔존 분리. `api/firebase-service-account.json` 배치. 시드 스크립트로 `ehsheh@gmail.com`(UID `sehm04g4TsOwfX0um8fQhHz7dq33`)을 superAdmin + 테스트 기관 admin 등록 | 인증·데이터 셋업 |
| 2026-05-23 | **도메인 1(마스터 데이터) UI 동작 확인** — 4탭 CRUD 정상. 다크모드 영속화 버그 수정(차량운행 잔존 — DB↔로컬 양방향 동기화가 미완성 상태로 로컬을 덮어쓰던 문제, localStorage SoT로 단순화) | M1 진행 |
| 2026-05-23 | **도메인 2(이용자) 작성·검증** — `Client`/`ClientProfile`/`ClientDisability` CRUD, 신규 등록 시 `clientNumber` 자동 생성(8자리 영숫자), 프로필 카드(성별·생년월일·만 나이·연락처·주소·행정동·소득구분), 다중 장애유형 칩, 종결/재활성화 워크플로 | M1 진행 |
| 2026-05-23 | **도메인 3(사업 트리) 작성** — `Category` 4단계 self-referential 트리. `parentId`/`level`/`path`/`isLeaf` 자동 관리(트랜잭션), 이름 변경 시 후손 path 일괄 갱신(raw SQL), leaf 메타 편집(`isInternal`·`isPaid`·target*) | M1 진행 |
| 2026-05-23 | **도메인 4(단체) 작성** — `PartnerOrganization` CRUD, 단체유형 FK 검증, 활성/비활성 필터, 마스터에 단체유형 없을 때 안내 메시지 | M1 코드 완료 |
| 2026-05-23 | **M2 진입** — Prisma에 `PerformanceRecord` 통합 모델 + `RecordType` enum + `ProgramEnrollment` 추가. Neon에 마이그레이션 `20260523051522_m2_performance_records` 적용. **부분 UNIQUE 인덱스 3종(INDIVIDUAL/ATTENDANCE·PARTNER·STAFF) + CHECK 제약(유형별 필수 필드)** 수동 SQL로 보강. AGGREGATE는 UNIQUE 없음(행 수 = 진행 회수). | M2 모델 |
| 2026-05-23 | **M2 라우트** — `/api/performance-records` (5유형 분기 POST + 목록/수정/삭제), `/api/performance-records/bulk` (ATTENDANCE/STAFF 일괄), `/api/enrollments` (명단 CRUD), `/api/categories/:id/attendance-matrix?year&month` (서버 집계). STAFF는 `isInternal=true` leaf만, ATTENDANCE는 명단 등록자만 허용. | M2 API |
| 2026-05-23 | **M2 UI** — `RecordEntryPage`(5유형 토글·유형별 폼: 개별 1줄/출석부 일괄 체크박스/집계 4칸/단체 선택/직원 일괄), `EnrollmentManager`(명단 등록 탭 + 매트릭스 출력 탭, O/슬래시 매트릭스 시각화). 사이드바에 "실적 입력", "출석부 관리" 메뉴 추가. | M2 UI |
| 2026-05-23 | **M3 진입 — 미들웨어** — `AuthenticatedRequest.role`을 5역할(`superAdmin/admin/teamLeader/employee/instructor`)로 확장. `requireRole(...roles)`·`scopeCategoriesForRole(orgId, role, uid)`·`canEditRecord(record, req)` 헬퍼 추가. instructor 스코프는 leaf의 `assignedUserIds.has(uid)` + 조상까지 포함. | M3 권한 |
| 2026-05-23 | **M3 진척률** — `api/src/lib/computeProgress.ts` 작성. 5유형 분기: INDIVIDUAL/ATTENDANCE=distinct clientId, STAFF=distinct participantUserId, AGGREGATE=COUNT rows + SUM 4칸, PARTNER=distinct partnerId + SUM headCount. `GET /api/categories/:id/progress?year` 엔드포인트(instructor는 본인 담당 leaf만). | M3 API |
| 2026-05-23 | **M3 스코프 적용** — `categories` GET / 트리에 강사 스코프 적용, `enrollments` 조회·등록 시 `assertCategoryAccess`, `performance-records` GET 목록·POST 등록·PATCH·DELETE에 강사 스코프 + `canEditRecord` 적용. 출석부 매트릭스도 강사 검증. | M3 API |
| 2026-05-23 | **M3 기존 모델 폐기** — Prisma 스키마에서 `Program/ProgramRecord/MealRecord/VisitRecord` 모델·enum(`ProgramCategory`·`MealType`·`VisitServiceType`) 제거. 마이그레이션 `20260523053452_m3_drop_legacy_models` 적용. `routes/index.ts`·라우터 파일 3종 삭제. **`CounselingRecord.clientCode → clientId` 전환** (M2-8 합류) — Client FK + null 허용(외부인용). | M3 모델 |
| 2026-05-23 | **M3 프론트** — `ProgressDashboard.tsx`(트리 + 진척률 바: 실인원·연인원·회수 + 유형별 분해표) 작성, 사이드바 "진척률" 메뉴 + `/admin/progress` 라우트 추가. `AuthGuard`/`App.tsx` 5역할 확장 — `/admin/*`는 `admin/teamLeader`, `/employee/*`는 `admin/teamLeader/employee/instructor` 허용. `types/user.ts UserRole` 갱신. | M3 UI |
| 2026-05-23 | **결정 4(폴리글랏 퍼시스턴스) 정리** — Firestore 담당 영역을 '도입 신청(`submitOrgApplication`)' 단 하나로 축소. `UserDeviceToken`·`Notification`·`Announcement`·`AnnouncementRead`를 Postgres로 일원화(Prisma 표·M6 계획과 일치). `Reservation`(차량 예약)·"클라이언트 캐시" 항목 제거(전자는 도메인 외부, 후자는 IndexedDB/SW Cache 영역). Cloud Functions 동기화는 가입 승인 1건만 사용하고, 결재→알림→감사 로그는 단일 Postgres 트랜잭션으로 처리. | 결정 4와 모델 표·M6 계획 간 모순 해소 |
| 2026-05-23 | **M1 보강 — 이용자번호 정책 도입** — `Organization.clientNumberPolicy` enum 4종(AUTO/MANUAL/HYBRID/HIDDEN) 추가. 마이그레이션 `20260523060000_add_client_number_policy`. `/api/organizations/me` GET·PATCH 라우트 추가, `ClientNumberPolicySettings.tsx`(4종 토글) + `useMyOrganization` 훅 작성. `ClientDetailPage`·`ClientManager`는 정책 = HIDDEN일 때 번호 칸 자동 숨김. 결정 #1의 "수동 재정의" 후속 — 기관마다 정책이 다르다는 요구에 대응 | 운영 다양성 |
| 2026-05-23 | **M1 보강 — 관항목 단계 정책 도입** — `Organization.categoryLevelCount` Int(@default 4) 추가(3 또는 4). `CategoryLevelPolicySettings.tsx`로 토글, `CategoryTreeManager`가 이 값으로 트리 깊이 분기. 일부 기관은 4단계가 과한 운영 패턴이라는 피드백 반영 | 운영 다양성 |
| 2026-05-23 | **M1 보강 — 이용자 종결 이력 누적** — 1차안에서는 `Client`에 `closedByUserId/reactivatedAt/reactivatedByUserId` 컬럼을 추가(`20260523073416_add_client_status_actors`)했으나, 시계열 이력이 필요하다는 판단으로 **`ClientStatusChange` 이력 테이블**로 교체(`20260523165136_add_client_status_change_history`, backfill 포함). 마지막-actor 컬럼은 drop. `GET /api/clients/:id`가 `statusChanges`(actor·reason·timestamp) 동봉, `ClientDetailPage`에 이력 타임라인 표시. `Client.status`/`closedAt`은 "현재 상태" 캐시 역할 유지 | 종결 사유 변경·반복 종결 케이스 추적 가능 |
| 2026-05-23 | **M1 보강 — 이용자 일괄 등록 + 매칭 미리보기** — `POST /api/clients/bulk/preview` + `POST /api/clients/bulk`. 엑셀 행 단위 검증 + 엑셀 내부 중복(이름+생년월일/전화 정확키 그룹화) + DB와의 정확/유사 매칭(이름+생년월일, 이름+전화 정규화) 결과를 반환 → 직원이 행별로 `create`/`skip`/`updateExisting` 액션 선택 후 본 등록. 헬퍼 `api/src/lib/clientMatch.ts`(`exactMatchKey`/`hasMatchableContent`/`normalizePhone`/`birthDateToISO`). `ClientManager`에 일괄 등록 마법사 UI 추가 | 종결자 중복 등록 방지·기존 이용자 프로필 정리 |
| 2026-05-23 | **M3 직후 보강 — 팀 마스터 5번째 탭 합류** — `master.ts`의 `MasterModel`에 `team` 추가, `/api/master/teams` CRUD 노출. `MasterDataManager`가 4탭 → **5탭**으로 확장(`teams` 라벨="팀"). `Team` 모델 자체는 M1에 이미 생성되어 있었으나 UI 진입점이 없었음 — 직원 관리 보강에서 팀 선택이 필요해지며 노출 | 운영 인터페이스 일관성 (4종 마스터와 동일 패턴) |
| 2026-05-23 | **M3 직후 보강 — 직원 관리 화면 재작성** — `EmployeeManager`를 `useEmployeeManager` 훅으로 분리. 통합 검색·통계 카드(총원/활성/사전등록/비활성), 우측 상세 패널에서 이름·전화·팀·역할·재직상태 인라인 편집. `PATCH /api/users/:id` 추가(이름·역할·팀 한번에) + Firebase Custom Claims 동기화. `EmploymentStatus` 4종 도입(`active`/`onLeave`/`resigned`/`disabled`) — 활성 그룹(active+onLeave 로그인 가능) vs 비활성 그룹(resigned+disabled 로그인 불가). 휴직/복직 토글 + 부서·팀 관리 모달(`createMasterItem('teams')` / `deleteMasterItem`) | M1~M3 가동 시 시드 데이터 외에 직원 등록·역할 변경이 필요해짐. 차량운행 시절의 Firestore `users` 컬렉션과 공존(M3까지는 Postgres 미동기, 직원 메타는 Firestore가 SoT) |
| 2026-05-24 | **M1 보강 — 이용자 프로필 커스텀 필드** — Prisma에 `Organization.clientExtraFieldsDef Json?`(필드 정의) + `ClientProfile.extraValues Json?`(값) 추가. 마이그레이션 `20260524000000_add_client_extra_fields`. 지원 타입 5종(`text`/`number`/`date`/`select`/`textarea`) + `options` + `required`. `ClientExtraFieldsSettings.tsx` 정의 UI, `ClientManager`·`ClientDetailPage` 동적 렌더링. API에서 정의에 없는 key/타입 불일치 값을 거르고, 빈 값은 저장하지 않음 | 기관별로 인구통계 항목(직업·세대유형·복지카드·기초생활수급 등)이 달라 마스터 8칸으로는 부족 |
| 2026-05-25 | **M1 대규모 재설계 — 카테고리 회계연도 스코프 도입** — 기존 `Organization.categoryLevelCount` 단일 정수 정책 폐기. **`CategoryYearPolicy` 모델**(orgId + fiscalYear → `levelLabels String[]`) 신규: 같은 기관도 년도마다 단계 수(1~5)·단계명을 자유 커스터마이즈 가능(예: 2025년 "대/중/소/세목" 4단계 → 2026년 "관/항/목" 3단계). `Category`에 `fiscalYear Int` 컬럼 추가, 기존 행 모두 2026으로 백필. UNIQUE 키를 `(orgId, path)` → `(orgId, fiscalYear, path)`로 변경(같은 사업명이 년도마다 별개 행으로 존재 가능). 마이그레이션 `20260525000000_category_year_scope`(컬럼 존재 여부 분기 + 단계 수에 따른 기본 라벨 자동 매핑). API: `GET/PUT/DELETE /api/categories/policies[/:year]`, `GET /api/categories/years`, `POST /api/categories/copy-from-year`(전년도 트리를 새 년도로 복제). 프론트: `lib/fiscalYear.ts`·`useFiscalYear` 훅·`CategoryLevelPolicySettings`를 회계연도별 단계명 편집 UI로 재작성. `AdminLayout`·`CategoryTreeManager`·`ProgressDashboard`·`RecordEntryPage`·`EnrollmentManager`에 회계연도 선택기 통합. 회계연도는 **양력 1월 고정**(결산기 다양화는 Post-MVP) | 시트 운영의 "연도별 사업체계 변경"(매년 보조사업 명세서가 바뀜) 워크플로 직접 반영. 단계명도 '관/항/목'·'대/중/소/세목' 두 운영 패턴이 공존해 단계 수만으로는 부족 |
| 2026-05-25 | **M3 보강 — 사업별 "담당자 외 입력 허용" 플래그** — `Category.allowNonAssigneeInput Boolean @default(false)` 추가. 마이그레이션 `20260525120000_add_allow_non_assignee_input`. instructor 스코프(`scopeCategoriesForRole`)가 `assignedUserIds.has(uid)` 조건에 이 플래그를 OR로 결합 → true인 사업은 모든 instructor가 입력 가능. `CategoryTreeManager` leaf 편집 UI에 토글 노출 | "강사 본인 사업만"이라는 기본 정책의 예외 케이스(공동 운영 사업·임시 대체 강사) 처리. 사업 단위로 명시 오버라이드해 권한 헬퍼는 단순 유지 |
| 2026-05-25 | **M2 보강 — AGGREGATE 다중 행 일괄 입력 페이지** — `BulkAggregateEntryPage.tsx`(사이드바 "집계 일괄 입력" 메뉴, `/admin/bulk-records`) 신규. 최대 500행을 한 화면에 누적(날짜·사업·세션·무료남/여·유료남/여·메모) 후 검증·확정. `POST /api/performance-records/bulk-aggregate` 라우트 추가(트랜잭션). 시트로 운영 중인 캠페인/후원/일일 통계 입력 워크플로를 1:1 재현 | AGGREGATE는 같은 (사업·일자)에도 N행 자유라 단건 폼이 비효율. 한 화면에서 한 달 분량을 한 번에 확정하는 시트형 UX 필요 |
| 2026-05-25 | **M2 보강 — 이용자 카드 직접 진입 + 일괄 등록 모달 정비** — `/admin/clients/:id` 라우팅(`ClientDetailPage` 진입점) 추가, 목록에서 행 클릭 시 상세 카드 진입. `ClientBulkRegisterModal.tsx`·`CategoryBulkRegisterModal.tsx`·`RecordBulkUploadModal.tsx`로 각 도메인의 엑셀 일괄 등록 모달을 통일된 마법사 패턴(미리보기 → 액션 토글 → 확정)으로 정비. superAdmin에서는 기관 일괄 등록(`OrgBulkRegisterModal.tsx`)으로 동일 패턴 확장 | 시트 '이용자1인' 흡수 1단계 — M1 카드 + M2 누적·이력 표시까지 같은 화면에서 처리. 일괄 등록은 도메인마다 매칭 로직이 달라 모달 분리하되 마법사 UX는 공통 |
| 2026-05-26 | **M3 보강 — 직원별 관리자 화면 권한 세분화** — `User.adminPagePermissions Jsonb?` 추가(마이그레이션 `20260526000000_add_admin_page_permissions`). 10개 관리자 페이지 키(`dashboard`/`employees`/`clients`/`partners`/`categories`/`records`/`bulk-records`/`enrollments`/`progress`/`master`)에 대해 `none`/`read`/`write` 3단계 권한 매핑. `ROLE_ADMIN_PAGES` 기본 프리셋(employee=대시보드·실적·집계, instructor=+명단). `AdminLayout` 사이드바·`useAuth`에서 권한 조회로 메뉴 자동 필터·읽기전용 강제. `EmployeeManager`에 페이지별 권한 편집 UI 추가 | 동일 `employee`/`instructor` 역할 내에서도 기관마다 보여줄 메뉴가 달라 역할 5종만으로는 불충분. 페이지 단위 미세 오버라이드로 해결 |
| 2026-05-26 | **M3 정책 재설계 — 담당 팀 도입 + `allowNonAssigneeInput` 폐기** — `Category.assignedTeamIds String[]` 추가, `allowNonAssigneeInput` 컬럼 삭제(마이그레이션 `20260526215930_add_assigned_team_ids`). instructor 입력 허용 정책 변경: `assignedUserIds` OR `assignedTeamIds`(소속 팀 일치). **둘 다 빈 배열이면 해당 기관 instructor 전원 허용**(이전 별도 토글이 하던 역할 흡수). `scopeCategoriesForRole` 헬퍼·`CategoryTreeManager` leaf 편집 UI 갱신 | 사업이 팀 단위로 운영되는 경우(예: 사례관리팀이 공동 담당) 개인 단위 지정이 번거롭고, 별도 "비담당자 허용 토글"은 의미 중복. 빈 배열 = 무지정 = 전원 허용으로 단순화 |
| 2026-05-26 | **Cloud Functions — 미활성 기관 일괄 리마인더** — `functions/src/sendBulkReminder.ts`(superAdmin onCall) 추가. 승인된 기관 중 일정 기간 미접속·미입력 기관에 알림톡 일괄 발송. `index.ts`에서 비즈니스 로직 분리(D13 가이드). | 다기관 운영 중 활동 저조 기관 깨우기. 본 도메인 플랜 범위 외이지만 운영 도구로 기록 |
| 2026-05-28 | **M3 모델 재설계 — `Category.isInternal` 폐기 + `instructorUserIds` 도입** — STAFF 유형을 `isInternal=true` leaf로 격리하던 정책 폐기. 대신 `Category.instructorUserIds String[] @default([])` 컬럼 신설 — 사업의 **실제 수업 진행자**(강사) 식별용으로, 권한 담당자(`assignedUserIds`)와 의미를 분리. RecordType `STAFF` 주석을 "직원이 참여자인 실적"으로 일반화하여 어떤 leaf에서도 STAFF 입력 가능. 마이그레이션 3종: `20260528000000_drop_category_is_internal`(컬럼 drop), `20260528010000_org_role_permission_templates`(`Organization.rolePermissionTemplates Jsonb?` — 역할별 관리자 메뉴 기본값 템플릿, `User.adminPagePermissions` 보강), `20260528020000_add_category_instructor_user_ids`. 진척률(`/progress`)·출석부 매트릭스 권한 검사가 `instructorUserIds.has(uid)`도 OR로 허용 | 권한(누가 입력할 수 있는가) ≠ 강사(누가 수업을 진행했는가) 의미 분리. 사업 마스터에 "이 사업의 강사 명단"이 필요해진 요구 + 직원 대상 사업 제약을 leaf 플래그로 강제하기보다 입력 유형 선택권을 직원에게 일임 |
| 2026-05-28 | **마이그레이션 적용 사고 수습 — `categories` 테이블 매핑 오타 + 멱등 가드 부재** — Neon 운영 DB에 `20260528000000_drop_category_is_internal`이 적용 실패한 채 남아 있었고(`ALTER TABLE "Category"` ← Prisma 모델명 그대로 사용, 실제 테이블은 `@@map("categories")`), 이로 인해 `/api/categories?year=2026`가 500을 반환해 사업 관리 화면이 빈 상태로 보이는 사고 발생. 마이그레이션 SQL의 테이블명을 `"categories"`로 수정, 세 신규 마이그레이션 모두 `ADD COLUMN IF NOT EXISTS` / `DROP COLUMN IF EXISTS`로 멱등화. 이전 실패 마이그레이션 `20260526215930_add_assigned_team_ids`는 컬럼이 이미 생성된 상태라 `--applied`로 정리. 커밋 `deedf8c` | Prisma가 `@@map` 매핑을 마이그레이션 SQL에 자동 반영하지 않는 함정. 부분 적용 후 재실행 가능성 확보 |
| 2026-05-28 | **운영 보조 스크립트 2종 신설** — `api/scripts/diagnose-categories.ts`(조직×회계연도×isLeaf 분포 + 2026 leaf 샘플 출력, 사업관리 화면 비어 보이는 사고 진단용)와 `api/scripts/migrate-flat-categories-to-tree.ts`(이름에 `-`가 포함된 flat leaf를 prefix 그룹으로 묶어 부모 노드 생성 + 자식 leaf 재연결, 트랜잭션 + 드라이런·`--apply`·`--org=`·`--year=` 플래그, leaf-name unique 인덱스 보호용 suffix 충돌 검출). 마이그레이션 스크립트는 `id` 유지 → 실적·등록명단 참조 무결성 보장 | 운영 데이터가 "방화2동사례관리-등록"·"방화2동사례관리-점검"처럼 flat 1단계로 등록된 상태를 사후에 트리화하는 일회성 도구 |
| 2026-05-28 | **M8 선행 — 통계 페이지 정식 진입(`/admin/progress` 재배치)** — `StatisticsDashboard.tsx`(3탭: 사업 분류별 / 이용자별 / 나이대별) + `CategoryStatsTab`·`ClientStatsTab`·`AgeStatsTab` + `shared/CategoryTreeView`. 백엔드 `/api/statistics/by-category`·`/by-client/:id`·`/by-age` 라우트(공통 `resolveLeafCategories` 헬퍼로 카테고리 트리 중간 노드 클릭 시 path prefix 하위 leaf 일괄 집계). 5유형 분기 집계(INDIVIDUAL/ATTENDANCE=실인원 4칸×성별/유료·연인원, AGGREGATE=4칸 합, PARTNER=단체수+headCount, STAFF=별도). `lib/excelExport.ts`로 실적 raw 엑셀 내보내기. 사이드바 "진척률" 메뉴를 "통계"로 재명명, 기존 `ProgressDashboard.tsx` 삭제 | M8(통계·BI 모듈) 본격화 전 시트 운영의 "사업분류별 실적 집계표"를 자체 React로 1차 구현. M3에서 만든 `computeProgress` 단일사업 헬퍼와 별개로 화면 전용 다사업 그리드 집계가 필요 |
| 2026-05-28 | **M2 보강 — 실적 일괄 업로드/등록 UX 전면 개편(3유형 지원)** — 기존 `RecordBulkUploadModal`이 AGGREGATE 전용이던 것을 **이용자 일괄 업로드와 동일한 3단계 UI**(템플릿 다운로드 → 가이드 → 파일 첨부)로 리팩토링하고, 상단 유형 토글(개별/인원·건수/단체) 추가. 유형마다 컬럼·템플릿·미리보기 표가 다르며, 잘못 매칭/검증된 행이 있으면 등록 버튼 비활성. 식별 컬럼을 **사업경로 → 세부사업명(leaf name)**으로 전환 — `(orgId, fiscalYear, name)` UNIQUE(부분 인덱스) 덕분에 안전. 백엔드에 `/api/performance-records/bulk-individual`(이용자번호 우선 → 이름 → 동명이인 시 생년월일 식별)·`/bulk-partner`(단체명 매칭, 미등록 단체는 오류) 라우트 신설, `bulk-aggregate`와 동일하게 1행이라도 검증 실패면 전체 거부. 추가로 **`RecordBulkRegisterModal.tsx`**(인라인 표 붙여넣기) 신설 — 이용자 일괄 등록과 동일한 UX로 표에 직접 타이핑·붙여넣어 일괄 등록(개별/인원·건수/단체 유형 토글). 실적 입력 페이지 헤더에 "일괄 업로드 / 일괄 등록 / + 실적 입력" 3버튼 배치 | 시트 운영에서 한 번에 수십~수백 건씩 실적을 넣는 워크플로가 AGGREGATE 외에도 개별·단체에 모두 필요. 식별 키도 전체 path 입력은 사용자 부담이 커서 leaf 이름으로 단순화 |
| 2026-06-07 | **개인정보 처리방침·이용약관·FAQ 정비 + 데이터 국외 이전 조사** — 신청 폼 점검 중 법적 고지 문서가 실제 도메인(이용자 민감정보 처리)과 불일치함을 발견해 `PrivacyPage`·`TermsPage`·`shared/faqData.ts` 텍스트 수정. 더불어 "데이터 국외 미이전" 단정의 사실 여부를 코드 기준으로 조사 → **일부 국외 처리(Gemini/Sentry/EmailJS/Firebase Auth) 확인**, 처리방침에 국외 이전 고지로 정정. Vertex AI 서울 리전 전환 타당성도 조사(결론: 현 모델로는 보류). **백엔드 코드·인프라 변경 없음 — 문서 텍스트만 수정.** 상세는 아래 "개인정보·법적 고지 정비 + 데이터 국외 이전 조사" 섹션 | 도메인 모델 확장과 별개로, 실제 처리 데이터(장애·소득 등 민감정보)에 맞춘 법적 고지 정합성 확보 |
| 2026-06-07 | **첫 실데이터 운영 배포 + superAdmin 플랫폼 운영 대시보드** — 3개 표면(Cloud Run API·Hosting·Functions) 운영 배포 완료. 크로스-기관 집계 `GET /api/platform-stats/overview`(requireSuperAdmin, organizationId 격리 우회) + `OperationsDashboard.tsx`(전체 기관 KPI·실적유형분포·월별추이·이용자성별·기관규모 차트, `operations/` 하위 분리) 신규. **배포 과정에서 드러난 운영 결함 수정**: ① api 프로덕션 `tsc` 빌드에 테스트 파일이 포함돼 타입에러로 빌드 실패하던 것 → `tsconfig` exclude에 `__tests__`/`*.test.ts` 추가(Docker가 dist만 COPY하는 구조라 치명적) ② `@paralleldrive/cuid2`가 categoryService 직접 의존인데 supertest transitive에만 설치돼 prod에서 누락 → dependencies 명시 ③ firebase-admin이 컨테이너에 없는 서비스계정 JSON을 읽어 시작 실패 → `K_SERVICE`(Cloud Run)에서 ADC(`applicationDefault`)로 분기 ④ Cloud Run 환경변수(DATABASE_URL/FIREBASE_PROJECT_ID/CORS_ORIGINS/KAKAO_REST_API_KEY)가 이미지에 구워져 있던 것 → 평문 env-vars로 정식 등록. **레거시 Functions 6개 삭제**(computeDashboardStats·ocrDashboard·refreshDashboardStats·reservationReminder·syncCalendarToApp·verifyMileageConsistency). **프론트 운영 이슈**: 구글 로그인 `signInWithRedirect`→`signInWithPopup` 전환(앱 도메인 web.app ≠ authDomain firebaseapp.com이라 서드파티 쿠키 차단으로 세션 유실), CSP에 `tosspayments` 도메인 허용, COOP `same-origin-allow-popups`, reCAPTCHA 키를 차량운행일지(`vehicle-drive-log`, 별개 운영 서비스)와 공유하던 것 → 실적관리 전용 v3 키로 분리. 커밋: `feat(superAdmin)`·`fix(api)`×3·`fix(csp)`×2·`fix(auth)`·`docs`×2 | M0의 "운영 배포 시점 Cloud SQL 전환" 계획은 **실제로는 Neon 유지**. 첫 실데이터 가동을 운영 대시보드로 end-to-end 검증(기관 6·이용자 16·실적 17건 정상 집계 확인). 인프라 운영 사실은 메모리(`project_cloud_run_deploy_ops`·`project_firebase_frontend_ops`)에도 기록 |

> ⚠ **PostgreSQL ↔ Firestore 직원 메타 이중 저장 정리는 별도 작업 필요**: 위 보강에서 직원 관리 화면은 `getOrganizationMembers`(Firestore)·`updateDoc`(Firestore)을 주로 사용하면서 역할 변경 시에만 Postgres `PATCH /api/users/:id`로 동기화한다. 결정 4(폴리글랏 퍼시스턴스)에 따르면 `User`는 Postgres가 SoT이므로 차후 M4 이전에 Firestore `users` 컬렉션 의존 제거·Postgres 단일 SoT 화 필요 (계획에 항목 추가 검토).

---

## 개인정보·법적 고지 정비 + 데이터 국외 이전 조사 (2026-06-07)

신규 도메인이 **이용자(대상자)의 민감정보(장애·소득·상담기록)까지** 처리하게 됐는데, 기존 법적 고지 문서(이용약관·개인정보 처리방침)는 마치 직원 로그인 정보만 다루는 것처럼 작성돼 있었다. 기관 사용 신청 폼(`OrgApplicationPage`) 점검 중 이 불일치를 발견해 정비하고, "데이터가 해외로 이전되지 않는다"는 통념이 사실인지 코드 기준으로 검증했다.

> ⚠ **이 작업은 문서 텍스트 수정만 했다. 백엔드 코드·인프라(Gemini 호출, Firestore/Storage 리전, Cloud Run 등)는 변경하지 않았다.**

### A. 법적 고지 문서 정비 (수정 완료)

**구조 전환의 핵심**: 이 서비스는 B2B SaaS로, **기관 = 개인정보처리자 / 서비스 제공자 = 수탁자(위탁 처리)**. 기존 문서엔 이 구분이 없었다.

| 파일 | 변경 |
|---|---|
| `src/components/auth/PrivacyPage.tsx` 제1조 | 수집 항목을 **① 직원 계정 정보** / **② 이용자(대상자) 정보**(성별·생년월일·연락처·주소·행정동·소득·장애·상담·출석)로 재구성. ②는 기관이 입력·서비스가 수탁 처리함을 명시 |
| 〃 제2조 | 이용 목적에 "이용자 실적·출석·상담 기록 관리", "통계·평가 보고서 생성" 추가 |
| 〃 제5조 | ⚠ **사실과 다른 문구 정정** — 제목 "탑승자 정보 정책"(운송 템플릿 복사 오타) → "이용자 정보 정책", 본문 "민감한 식별 정보는 절대 기록하지 않음"(장애·소득 실제 저장과 모순) → "주민번호 미수집 / 민감정보는 사업 목적 한정 처리 / 동의·근거 확보는 기관 책임"으로 수정 |
| 〃 제6조 | 제목에 "처리위탁" 추가 + 수탁사(Google·Gemini·오류모니터링·이메일) 명시 + **국외 이전 고지 문구** 추가 |
| 〃 제9조 | "Firebase 보안 규칙으로 격리" → 실제 구조인 **organizationId 기반 격리**로 수정, 핵심 데이터 국내(서울) 저장 명시(국외 처리는 제6조 참조) |
| `src/components/auth/TermsPage.tsx` 제4조 | "기관은 입력하는 이용자 개인정보의 적법한 수집·이용 근거를 확보할 책임" 조항 추가 |
| 양 페이지 + `OrgApplicationPage` | 다크모드 호버 클래스 오타(`dark:text-*` → `dark:hover:text-*` / `dark:group-hover:text-*`) 수정 |
| `shared/faqData.ts` | FAQ 2종 추가 — `client-data-handling`("이용자 개인정보 처리 책임 구조"), `data-management`("저장 위치·보관기간·파기·열람권"). 이 파일은 정본이라 functions 빌드·AI 챗봇 프롬프트에 자동 반영 |

### B. 데이터 국외 이전 — 조사 결과 (코드 근거)

"해외 미이전"은 **사실이 아니었다.** 핵심 DB는 국내지만 일부 기능은 국외 처리된다.

| 영역 | 코드 근거 | 처리 위치 |
|---|---|---|
| AI 증빙서류·실적 분석 | `GoogleGenAI({ apiKey })` + `generativelanguage.googleapis.com` (askAI/autoVerifyDocument/ocrDocument/ocrDashboard/generateFeedbackDraft/regenerateFeedbackDraft **6개 함수**, 공용 헬퍼 없이 인라인) | **국외** (표준 Gemini Developer API — 리전 보장 없음) |
| 오류 모니터링 (Sentry) | `functions/src/sentry.ts` + 프론트/API 공통 | **국외**(US/EU) |
| 이메일 발송 (EmailJS) | `sendApprovalEmail`·`sendRejectionEmail`이 `@emailjs/nodejs` | **국외**(US) |
| 인증 (Firebase Auth) | Google Identity | **국외**(Google 글로벌, Firestore 리전 무관) |
| 알림톡 (카카오) | `sendAlimtalk` | 국내 |
| 이용자·실적 DB | Cloud Run/Cloud SQL `asia-northeast3` (`firebase.json` rewrite) | **국내(서울)** |

→ 처리방침 제6조에 국외 이전을 정확히 고지하는 것으로 대응(수정 완료). **단, 법무 검토 필요** — 개인정보보호법상 국외 이전은 이전받는 자/국가/시점·방법/항목/보유기간을 구체 기재 + (민감정보는) 별도 동의 요건이 있다.

### C. Vertex AI 서울 리전 전환 타당성 — 조사 결과 (결론: 보류)

"Gemini를 서울 리전 Vertex AI로 돌려 국내 처리 보장"이 가능한지 조사. **현 모델로는 어렵다는 결론.**

- ✅ 서울(asia-northeast3)은 Vertex AI 생성형 AI 제공 리전이고, **저장(at-rest) 데이터 레지던시는 한국 포함**.
- ❌ **제약 1 — 모델 가용성**: "2025년 6월 이후 출시된 Gemini 2.5+ 및 이후 모델은 **global 엔드포인트 전용**"이라 현재 코드의 `gemini-3.1-flash-lite`는 서울 리전 엔드포인트에서 호출 불가. global 엔드포인트는 데이터 레지던시 미지원.
- ❌ **제약 2 — 추론 레지던시**: ML 처리(추론) 레지던시의 **공식 보장은 US/EU 한정**. 아시아 리전은 at-rest만 보장, 종량제 추론이 국내에 머무는지는 구글 공식 문서로 보장되지 않음.
- → 최신 모델은 global 전용이고, 구형 모델로 다운그레이드해도(품질 저하 + 재검증 비용) 추론 국내 보장이 안 되므로 **전환 보류**. (확정 전 Cloud Console → Vertex AI Model Garden에서 모델별 asia-northeast3 지원 여부 직접 확인 권장 — 로그인 필요)
- **대안 후속 조사 옵션(미실행)**: ① 국내 AI 사업자(네이버 클로바·업스테이지) OCR/LLM 전환, ② Sentry PII 스크러빙(이전 대신 비식별화), ③ 이메일 국내 SMTP/알림톡 일원화.

근거 문서: [Google Cloud generative AI data residency (at-rest)](https://cloud.google.com/blog/products/ai-machine-learning/google-cloud-generative-ai-data-residency-guarantees-for-data-stored-at-rest) · [Vertex AI data residency](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/learn/data-residency) · [Gemini 2.5 Flash-Lite 모델](https://cloud.google.com/vertex-ai/generative-ai/docs/models/gemini/2-5-flash-lite) · [개발자 포럼: 추론 리전 보장 여부](https://discuss.google.dev/t/vertex-ai-generative-ai-is-inference-location-guaranteed-within-region-for-pay-as-you-go/298384)

### D. 미해결 의사결정 (신규)

- **국외 이전 법무 검토** — 처리방침 제6조의 국외 이전 고지를 실제 수탁사명·국가·항목·보유기간으로 구체화하고, 장애 등 **민감정보의 Gemini 국외 전송**에 대한 정보주체 동의 절차 확보 여부 확정.
- **Firestore/Storage 버킷 리전 실측** — "핵심 데이터 국내 저장" 문구의 정확성을 위해 레거시 Firestore와 Storage 버킷이 실제 `asia-northeast3`인지 확인. 다르면 처리방침 문구를 정확한 범위로 한정.
- **"국내 처리 필수"가 계약 요건이 될 경우의 기술 대응** — C의 대안(국내 AI 전환 등) 중 무엇을 채택할지. 현재는 고지로 대응하되 미정.

---

## 남은 의사결정 (실행 진입 전 확정 필요)

1. ~~**`clientNumber` 자동 생성 규칙**~~ — ✅ **2026-05-23 확정**: **8자리 영숫자 코드**(예: `K8M3-A2D9`). 시스템 랜덤 생성 후 중복 검사, 관리자 수동 재정의 가능. **2026-05-23 보강**: 기관별로 정책이 달라 `Organization.clientNumberPolicy` enum 4종(`AUTO`/`MANUAL`/`HYBRID`/`HIDDEN`)으로 일반화. `MANUAL`은 등록 시 직접 입력 강제, `HYBRID`는 빈 값일 때만 자동 생성, `HIDDEN`은 UI 노출 차단(내부적으론 항상 발급).
2. **instructor 계정 발급 흐름** — admin 화면에서 이메일+이름으로 즉시 발급(Firebase Admin SDK `createUser`) vs 이메일 초대 후 본인이 가입(`createInvitation`).
3. **CSV 임포트 규모** — 동기 처리 임계점(예: 1,000행) 이상은 비동기 큐로 보낼지, MVP에선 동기 한도만 검증할지.
4. ~~**`teamLeader` 권한을 MVP에 포함시킬지**~~ — ✅ **2026-05-23 확정**: **M5로 미루기**. `Team` 모델과 `User.teamId`는 M1에 미리 생성, 권한 매트릭스는 M5 운영일지와 동시 활성.
5. ~~**`AdminLayout`/`EmployeeLayout` 메뉴 라우트**~~ — ✅ **2026-05-23 확정 (M3)**: `/admin/*`는 `admin/teamLeader`, `/employee/*`는 `admin/teamLeader/employee/instructor` 허용. `AdminLayout` 메뉴는 5역할 공통 (강사는 진입 시 카테고리 트리가 본인 담당만 자동 필터). `M5`에서 `teamLeader` 활성 시 추가 분기 검토.
6. ~~**`extraFieldsDef` 지원 타입 범위**~~ — ✅ **2026-05-23 확정**: **MVP는 `int`/`decimal`/`string` 3종**. `date`/`bool`/`enum`/`textarea`는 Post-MVP 요구 발생 시 확장.
7. **AGGREGATE 4칸 기본 라벨** — 시트는 무료남/무료여/유료남/유료여 고정이지만, 무성별·무료유료 무관한 사업이면 비워둘지 별도 단순 폼 옵션 둘지.
8. **유형별 집계 후 합산 정책 재확인** — 사업 X에 개별 10명 + 집계 3행 입력 시 실인원=13으로 단순 합산하는 게 보고서 의도와 맞는지(중복 인원 가능성).
9. **단체(PARTNER) 사업의 "개별 참여자도 추적"이 가끔 필요한가** — 즉 단체가 데려온 자원봉사자 명단을 별도로 기록할지(현재는 headCount 숫자만).

### M8 진입 전 확정 필요 (통계·BI)

10. **횟수 컬럼 정의** — 시트 5종의 `횟수`가 `COUNT(DISTINCT date, session)` (그날 진행 회수)인지 `COUNT(*)` (총 출석 행수)인지. 운영 의미 재확인 필요. 디폴트 안: `COUNT(DISTINCT date, session)`.
11. **AGGREGATE 4칸의 성별 매핑** — 시트의 무료/유료×남/여 컬럼에 AGGREGATE의 `freeMaleCount/freeFemaleCount/paidMaleCount/paidFemaleCount`가 1:1 매핑되는지 검증.
12. **PARTNER 성별 분리** — 시트 5종에선 PARTNER가 성별 4칸에 어떻게 들어가는지(현 디폴트 안: 성별 칸 미포함, 합계 칸에만 가산).
13. **이용자 유료/무료 분류 정책** — 한 이용자가 무료·유료 둘 다 참여 시 BI 도넛에서 어떻게 분류(옵션: 최근값 / 다수결 / 양쪽 카운트). 디폴트 안: '복합' 카테고리 추가.
14. **`기본정보` 시트 탭의 내용** — 마스터 데이터인지 이용자 명단인지. 사용자 추가 확인 필요.
15. **Excel/PDF 내보내기 라이브러리** — `exceljs` vs `xlsx` 중 선택. M8 진입 시 확정.
16. **BI 쿼리 캐싱** — 100기관 × 월 100만건 부하 가정 시 view/마테리얼라이즈드 뷰 vs Redis 캐시. M8 초기엔 raw 쿼리 + 인덱스로 가고 부하 측정 후 결정.
17. **소속(Team) 필터 활성 시점** — M5(teamLeader 권한)와 동시 활성. M1~M4 사이엔 BI 자체가 없으므로 무관.
18. **지도 라이브러리 선택** (M8.5) — 좌표 점 시각화 도입 시 `react-leaflet` / `kakao-maps-sdk-react` / `@react-google-maps/api` 중 결정. 행정동 단위라면 도입 불필요.
19. **`ClientProfile` 좌표 컬럼 추가 여부** — `latitude Float?, longitude Float?`. 좌표 점 지도(M8.5) 도입 시 필요. 1회 지오코딩 vs 외부 API 실시간 전략도 함께 결정.
20. **회원 대시보드 "활성/종결" 카운트 기준** — `Client.status = 'closed'`만 종결로 볼지, 6개월 이상 미참여도 포함할지.

### 구조 재검토 항목 (2026-05-23~25 추가)

25. ~~**관항목 단계 정책의 가변성**~~ — ✅ **2026-05-25 확정**: 단순 3/4 토글로는 운영 패턴(년도별 사업체계 개편, '관/항/목' vs '대/중/소/세목' 명칭 공존) 미충족. `Organization.categoryLevelCount` 폐기 후 **`CategoryYearPolicy(orgId, fiscalYear, levelLabels[])`** 모델로 재설계, 1~5단계 + 단계명 자유. 회계연도는 양력 1월 고정.
26. ~~**이용자 프로필 인구통계 칸의 자유도**~~ — ✅ **2026-05-24 확정**: 마스터 8칸 고정으로는 기관별 운영 요구(직업·세대유형·복지카드 종류 등) 미충족. `Organization.clientExtraFieldsDef` + `ClientProfile.extraValues`로 기관별 자유 정의. 타입 5종(text/number/date/select/textarea) + required + select options.
27. ~~**instructor 권한의 사업별 오버라이드**~~ — ✅ **2026-05-26 재확정**: 1차안(2026-05-25)의 `Category.allowNonAssigneeInput` 토글 폐기. **`Category.assignedUserIds`(개인) OR `Category.assignedTeamIds`(팀) OR 둘 다 빈 배열(=전원 허용)** 로 통합. 권한 헬퍼(`scopeCategoriesForRole`)는 3조건 OR로 결합, 별도 플래그 없음.

29. ~~**STAFF 유형의 사업 격리**~~ — ✅ **2026-05-28 확정**: `Category.isInternal` 플래그 폐기. 어떤 leaf에서도 STAFF(직원이 참여자인 실적) 입력 허용. 사업 마스터에는 별도로 `Category.instructorUserIds`(실제 강사 명단)를 두되 권한 결정과는 무관 — 권한(`assignedUserIds`+`assignedTeamIds`)과 강사(`instructorUserIds`)를 명시적으로 분리. 진척률/매트릭스 권한 검사는 `assignedUserIds` ∪ `assignedTeamIds` ∪ `instructorUserIds` ∪ (모두 빈 배열) 중 하나라도 일치하면 허용.

30. ~~**실적 일괄 등록의 카테고리 식별 키**~~ — ✅ **2026-05-28 확정**: 전체 `path`(예: `/지역사업/캠페인/희망나눔`)가 아니라 **leaf name 단독**(예: `방화2동사례관리-점검`)으로 식별. `(orgId, fiscalYear, name) WHERE isLeaf=true`에 부분 UNIQUE 인덱스가 이미 있어 안전. 전체 path 입력은 사용자 부담이 크고 깊은 트리에서 오타 가능성이 높음. 동음 leaf 이슈는 회계연도 스코프로 자연 분리됨.

28. **`User.adminPagePermissions` 기본값 정책** — `ROLE_ADMIN_PAGES` 프리셋(employee=대시보드/실적/집계, instructor=+명단)을 직원 생성 시 자동 채울지, 명시 부여 전까지 모든 키 미존재(=`none`)로 둘지. 현재 구현은 `null` 허용 + 키 없으면 `none` 처리. 신규 페이지 추가 시 기존 직원에 일괄 권한 부여 마이그레이션 정책도 함께 결정.
21. ~~**목표(Goal) 모델 도입 시점**~~ — ✅ **2026-05-23 확정**: **현 플랜안 유지**. M1에 `Category.targetCount/...` 임시 필드, M6에서 `Goal` 테이블로 자동 마이그레이션 스크립트 작성하여 이전. MVP 진척률 쿼리·UI 단순성 우선.
22. **`DailyOperationLog`에 `session` 필드 필요 여부** — 현 모델은 `@@unique([categoryId, date])`로 일자별 1건만 허용. 그러나 `PerformanceRecord`엔 `session`이 있어 같은 사업이 오전/오후 별도 일지를 쓰는 운영 패턴(예: 경로식당 + 도시락배달이 같은 leaf지만 시간대가 다름)이 있을 수 있음. 인터뷰에서 확정되지 않음. 필요 시 `session Int @default(1)` 추가 + UNIQUE를 `[categoryId, date, session]`로 변경.
23. ~~**`ClientProfile.disabilityType` 단일/다중**~~ — ✅ **2026-05-23 확정**: **다중**(조인 테이블 `ClientDisability`). 1인 복수 장애 표현 가능. 집계 시 중복 합산 주의(`COUNT(DISTINCT clientId)` 사용 강제).
24. **직원(`User`) Postgres SoT 전환 시점** — M3 직후 보강의 직원 관리 화면이 Firestore `users` 컬렉션과 Postgres `User` 모델을 모두 건드린다(역할만 동기화, 이름/팀/상태는 Firestore 단독). 결정 4와 모순. **MVP(M4) 진입 전에 정리** 권장: (a) `getOrganizationMembers`·`updateDoc(doc(db,'users',...))` 호출 제거, (b) `/api/users` 라우트가 이름·전화·팀·상태까지 모두 처리하도록 확장(`EmploymentStatus` 컬럼을 Prisma `User`에 추가), (c) `useEmployeeManager`가 `getOrganizationMembers` 대신 `GET /api/users?organizationId`만 사용. 차량운행 잔존 `Firestore.users` 의존 제거 작업과 함께 묶을 수 있음.
