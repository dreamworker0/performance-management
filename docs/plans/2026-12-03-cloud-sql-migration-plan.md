# 운영 DB 이전 계획 — Neon(싱가포르) → Cloud SQL(서울)

- 작성: 2026-12-03
- 상태: **전환 완료** (2026-12-26 10:04 KST) — 남은 일은 5단계 안정화·Neon 정리와 §6 처리방침
- 목표: 2027년 본격 운영 전에 운영 PostgreSQL을 Google Cloud SQL `asia-northeast3`로 옮긴다.

## 0. 착수하며 바꾼 것 (2026-12-26) — 아래 본문과 다르면 이 절이 우선한다

| 본문 | 바뀐 결정 | 이유 |
|---|---|---|
| PostgreSQL 17로 추정 | **16** | 백업 머리글의 서버 버전이 16.16이다. 17로 보인 것은 `pg_dump` 도구 버전이었다 |
| Secret Manager `DATABASE_URL`에 새 버전 추가 | 별도 시크릿 **`DATABASE_URL_CLOUDSQL`**을 두고 배포가 골라 붙인다 | env로 붙인 `latest`는 인스턴스가 뜰 때 읽힌다. 같은 시크릿에 얹으면 롤백한 옛 리비전도 새 주소를 읽어 롤백이 깨진다 |
| GitHub 시크릿 `DATABASE_URL` 교체 | 새 시크릿 `DATABASE_URL_CLOUDSQL` 추가 | 같은 이유. 스위치는 저장소 변수 `CLOUDSQL_INSTANCE` 하나다 |
| 백업은 Proxy 경유 `pg_dump` | **`gcloud sql export sql`**로 서버가 서울 버킷에 직접 쓴다 | 개인정보가 GitHub 러너(국외)를 거치지 않는다 |
| 리허설·전환 복원은 Cloud Shell | 서울 리전 **Cloud Run Job**(`postgres:18` 이미지) | 자료가 서울을 벗어나지 않고, 로그가 공개되지 않으며, 같은 절차를 되풀이할 수 있다 |
| 03:00 백업 | 실제로는 **07시 무렵** 끝난다 | GitHub 예약 실행이 밀린다. 전환 직전에는 최종 덤프를 새로 뜬다 |
| 전환 12/20 05:00 | **2026-12-26(토) 10:03~10:04** | 사용자가 공지를 마쳤고 이용이 거의 없던 시간이다 |

**전환 결과** — 저장 중단 약 1분(10:02:59~10:04:01). 표 29개·55,184행이 표별 해시까지 원본과 일치했고 마이그레이션 48개가 그대로 옮겨졌다.
전환 뒤 백업·`deploy_only`·`migrate_only`를 한 번씩 실행해 모두 성공했다. 실제 로그인으로 이용자 상세(복호화)·실적 저장·삭제를 확인했다.
Neon 운영은 읽기 전용으로 남아 있고, 전환 직전 덤프는 GCS `backups/pg/neon_final_20261226_010331.dump`다(자동 정리 대상이 아니므로 Neon 정리 때 손으로 지운다).

## 1. 왜 옮기나

1. **개인정보 국외 이전 해소.** 지금 이용자·실적 데이터는 Neon `ap-southeast-1`(싱가포르)에 있다. 처리방침 제6조에 국외 이전으로 고지하고 있다([PrivacyPage.tsx](../../src/components/auth/PrivacyPage.tsx)). 기관·지자체 계약과 점검에서 "핵심 데이터는 국내"라고 말할 수 있게 한다.
2. **지연 감소.** Cloud Run(서울)이 쿼리마다 싱가포르를 왕복한다. 2026-09-05 측정한 웜 응답 426ms에 이 왕복이 들어 있다([round2 scorecard W8](2026-09-05-round2-audit-scorecard.md)). 같은 리전이면 왕복이 수 ms로 준다.
3. **원래 계획의 마무리.** 2026-05-23 결정은 "개발은 Neon, 운영 배포 시점에 Cloud SQL로 전환"이었다([domain-expansion.md](2026-05-22-domain-expansion.md)). 운영이 시작되며 Neon에 그대로 남았다.

## 2. 결정 사항

| 항목 | 결정 | 근거 |
|---|---|---|
| 제품 | Cloud SQL for PostgreSQL, **Enterprise** 에디션 | AlloyDB·Enterprise Plus는 이 규모에 과하다. Micro는 Enterprise에만 있다 |
| 위치 | `asia-northeast3`, 단일 영역(Zonal) | HA는 비용 2배. 계약상 필요해지면 켠다 |
| 시작 사양 | **Micro**(공유 코어, RAM 0.6GB) | 첫 달 운영을 보고 올린다(§7) |
| 저장소 | SSD 10GB + 자동 증가 | 용량은 줄일 수 없으므로 작게 시작한다 |
| 백업 | 자동 백업 7개 + PITR(로그 7일) + 기존 일일 덤프(GCS 90일) 유지 | 인스턴스와 별개인 사본을 남긴다 |
| 보호 | 삭제 방지(deletion protection) 켬, 커넥터 강제(`--connector-enforcement=REQUIRED`), SSL 필수 | 공개 IP라도 IAM을 거친 커넥터·Auth Proxy만 받는다 |
| 유지보수 창 | 일요일 05:00 KST | 재시작이 생긴다. 19시 버스트·03시 백업과 겹치지 않게 |
| 접속 방식 | Cloud Run: 내장 Cloud SQL 연결(유닉스 소켓). CI·PC·Cloud Shell: Cloud SQL Auth Proxy | VPC 없이 IAM만으로 붙는다 |
| DB 사용자 | 내장 사용자 + 강한 비밀번호(Secret Manager) | IAM DB 인증은 Prisma 연결 갱신이 번거로워 보류 |

### 2.1 연결 수 제한 (Micro 필수 조치)

Micro의 기본 `max_connections`는 약 25다. 운영 Cloud Run은 **최대 인스턴스 20 · 인스턴스당 vCPU 1**(2026-12-03 확인)이고, Prisma는 인스턴스마다 연결 풀을 연다. 지금은 Neon 풀러가 이것을 가려 주지만 Cloud SQL 기본 구성에는 풀러가 없다.

- `DATABASE_URL`에 `connection_limit=2` (인스턴스당 2개)
- Cloud Run 최대 인스턴스 20 → **8** (`deploy-api.yml`에 명시, 콘솔 수정 금지)
- 계산: 8 × 2 = 16 + 마이그레이션·백업·수동 작업 여유 → 25 안쪽

### 2.2 접속 문자열 구성

접속 문자열 값은 문서에 적지 않는다(GUARD-1). Secret Manager에만 둔다. 구성 요소만 적는다.

| 쓰는 곳 | 호스트 | 추가 쿼리 파라미터 |
|---|---|---|
| Cloud Run (내장 연결) | `localhost` | `host=/cloudsql/performance-management-e52ed:asia-northeast3:<인스턴스명>`, `connection_limit=2` |
| CI·PC·Cloud Shell (Auth Proxy) | `127.0.0.1:5432` (Proxy가 연다) | 없음 |

DB 이름은 `perfmgmt`, 사용자·비밀번호는 0단계에서 만든다.

## 3. 영향 범위 (2026-12-03 조사)

| 위치 | 지금 | 바꿀 것 |
|---|---|---|
| Cloud Run `performance-management-api` | Secret Manager `DATABASE_URL`(`latest`) 참조 | 새 버전 추가 + `--set-cloudsql-instances` + `--max-instances 8` |
| `.github/workflows/deploy-api.yml` `migrate-api` 잡 | GitHub 시크릿 `DATABASE_URL`로 Neon에 직접 `prisma migrate deploy`(호스티드 러너) | Auth Proxy 스텝 추가. 저장소 변수 `CLOUDSQL_INSTANCE`가 있을 때만 켠다 |
| `.github/workflows/pg-backup.yml` | 매일 03:00 KST Neon `pg_dump` → GCS | 같은 Proxy 스텝. 이름·주석의 "Neon" 정리 |
| `.github/workflows/ci.yml` | 일회성 `postgres:16` 컨테이너 | 변경 없음. 서버 버전과 맞출지는 §8 결정 4 |
| `api/.env`(로컬 개발) | Neon **개발 브랜치** | §8 결정 2 |
| E2E | Neon `e2e` 브랜치 또는 로컬 PG | §8 결정 2 |
| `api/src/lib/prisma.ts` 머리 주석 | Neon 개발/운영 판별 안내 | Cloud SQL 기준으로 고친다 |
| `api/scripts/check-db-identity.ts` 등 운영 스크립트 | Neon 엔드포인트 기준 | 판별 기준 갱신 |
| 문서 | `CLAUDE.md`(스택), `.agent/workflows/cloud-run-deploy.md`·`setup.md`·`db-seed.md`·`db-export.md` | Cloud SQL·Proxy 기준으로 갱신 |
| 처리방침 | 제6조 국외 이전(Neon), 제9조 저장 위치 | §6 |
| Cloud Functions | PG를 직접 쓰지 않는다 | 변경 없음 |

IAM:

- Cloud Run 런타임 서비스 계정 → `roles/cloudsql.client`
- GitHub Actions의 WIF 서비스 계정(배포용·Firebase용 모두) → `roles/cloudsql.client`
- 사용자 계정(Cloud Shell·PC 작업) → `roles/cloudsql.client`

## 4. 단계

### 0단계 — 준비 (반나절, 사용자 + Claude)

1. Neon 운영의 PostgreSQL 버전을 확인한다(`SELECT version();`). 백업 클라이언트가 17이므로 17로 추정한다. Cloud SQL은 같은 메이저 버전으로 만든다.
2. 인스턴스를 만든다(§2 설정). 사용자가 콘솔에서 하거나, Claude가 `gcloud` 명령을 준비해 사용자 승인 뒤 실행한다.
3. DB `perfmgmt`와 앱 사용자를 만들고, 접속 문자열을 Secret Manager 새 시크릿 `DATABASE_URL_CLOUDSQL`에 넣는다. 운영 `DATABASE_URL`은 아직 건드리지 않는다.
4. IAM 역할을 붙인다(§3).
5. 결제 알림을 건다(월 3만 원 초과 시 메일).

### 1단계 — 배포 사슬 점검 + 연결 경로 PR (1~2일)

CLAUDE.md "대규모 작업은 배포 파이프라인 점검을 먼저"에 따라, 운영 동작을 바꾸지 않는 PR부터 머지해 CI → Deploy → Deploy API가 끝까지 초록인지 본다.

- **PR-1 `deploy-api.yml`·`pg-backup.yml`에 Auth Proxy 스텝** — 저장소 변수 `CLOUDSQL_INSTANCE`가 비어 있으면 건너뛴다. 머지해도 Neon 경로 그대로다. 머지 뒤 `pg-backup`을 수동 실행해 초록인지 본다.
- **PR-2 `deploy-api.yml`의 `gcloud run deploy`에 `--max-instances 8`** — Neon 상태에서 먼저 적용해 트래픽에 문제없는지 본다. `--set-cloudsql-instances`는 변수가 있을 때만 붙인다.
- **PR-3 문서·주석·판별 스크립트** — 전환 직후 머지한다.

### 2단계 — 리허설 (1일, 운영 무영향)

1. **운영 DB에 붙지 않는다.** GCS의 최신 일일 덤프(`backups/pg/backup_*.dump`)를 Cloud Shell로 받아 Cloud SQL에 `pg_restore --no-owner --no-acl`로 복원한다.
2. 검증 스크립트로 테이블별 행 수, `_prisma_migrations` 목록, 시퀀스 현재값을 덤프 원본과 대조한다.
3. 같은 이미지로 **트래픽 0% 태그 리비전**을 띄운다(`--tag rehearsal --no-traffic`, `DATABASE_URL_CLOUDSQL` 참조).
   - 이 리비전은 운영 Firebase Auth를 쓰므로 **조회만** 한다. 쓰기는 알림 발송(FCM) 같은 부작용이 있다.
   - `/health/ready`와 무거운 화면(실적 목록·통계·이용자 검색)의 응답 시간을 Neon 리비전과 비교한다.
   - 이용자 상세에서 연락처·주소가 복호화돼 보이는지 확인한다(`PII_ENCRYPTION_KEY` 그대로).
4. 간단한 부하(동시 20요청)로 연결 수가 25를 넘지 않는지 Cloud SQL 지표에서 본다.
5. 걸린 시간을 기록한다. 전환 당일 중단 시간 추정에 쓴다.
6. 리허설 리비전 태그를 지우고 리허설 DB를 비운다(`DROP DATABASE` 후 재생성).

### 3단계 — 사전 공지 (전환 7일 전)

- 기관 관리자에게 점검 안내: 일시, 30~60분 동안 저장 불가(조회는 가능), 영향.
- 처리방침 개정안 게시(§6).

### 4단계 — 전환 (일요일 05:00~06:00 KST, 중단 30~60분)

작업은 **Cloud Shell**에서 한다. WSL 러너·PC 네트워크는 Neon 접속이 불안정했다.

| 시각 | 할 일 | 확인 |
|---|---|---|
| T-30분 | 03:00 백업 성공 확인. 직전 리비전 이름 기록(롤백용) | `pg-backup` 초록 |
| T+0 | **쓰기 멈춤**: Neon DB를 읽기 전용으로(`ALTER DATABASE … SET default_transaction_read_only = on` + 기존 연결 종료) | 저장 시도가 실패하고 조회는 된다 |
| T+5 | Neon 최종 `pg_dump --format=custom` | sha256 기록 |
| T+10 | Cloud SQL에 `pg_restore` | 오류 0 |
| T+20 | 검증 스크립트(행 수·`_prisma_migrations`·시퀀스) | 원본과 일치 |
| T+25 | Secret Manager `DATABASE_URL`에 Cloud SQL 새 버전 추가(옛 버전은 유지). GitHub 시크릿 `DATABASE_URL`을 Proxy용으로 교체, 변수 `CLOUDSQL_INSTANCE` 설정 | — |
| T+30 | `deploy-api.yml` `deploy_only` 수동 실행. 시크릿 `latest`는 리비전을 만들 때 읽으므로 새 배포가 필요하다 | `/health/ready` 200 |
| T+35 | 스모크: 로그인, 이용자 목록·상세(복호화), 데모 기관에 실적 1건 저장·삭제, 통계 화면 | 오류 없음, Sentry 조용함 |
| T+45 | **진행/롤백 판단** (아래). 진행이면 공지 종료 | — |

**롤백** (T+45 판단 전까지만 싸다)

1. `gcloud run services update-traffic … --to-revisions=<직전 리비전>=100` — 직전 리비전은 Neon 접속 정보를 품고 있다.
2. Neon 읽기 전용 해제.
3. GitHub 시크릿·변수를 되돌린다.

진행으로 판단해 쓰기를 열면 새 데이터가 Cloud SQL에만 쌓인다. 그 뒤의 롤백은 역방향 덤프가 필요하므로, 문제는 **고쳐 나간다(fix forward)**.

### 5단계 — 안정화 (2주)

- 매일: Cloud SQL 연결 수·CPU·메모리, Sentry 5xx, 응답 시간.
- 첫 주 03:00 Proxy 경유 백업이 GCS에 쌓이는지 확인한다.
- 사양을 올릴 조건(§7)에 걸리면 올린다.
- 2주 뒤: Neon 운영에서 마지막 덤프를 떠 GCS에 보관하고 **Neon 운영 프로젝트를 삭제**한다. 처리방침 개정 시행일을 이날로 맞춘다(§6).

## 5. 일정 (안)

| 날짜 | 단계 |
|---|---|
| 12/4(금) | 0단계 준비 |
| 12/7(월)~12/9(수) | 1단계 PR-1·PR-2 머지와 배포 사슬 확인 |
| 12/10(목) | 2단계 리허설 |
| 12/13(일) | 3단계 공지(전환 7일 전) |
| **12/20(일) 05:00** | 4단계 전환 |
| 12/20~2027-01-03 | 5단계 안정화 |
| 2027-01-03(일) | Neon 운영 삭제, 처리방침 개정 시행 |

## 6. 개인정보처리방침 개정

- 기존 패턴대로 현행본을 `src/components/auth/privacyArchive/PrivacyYYYYMMDD.tsx`로 보관하고 `PrivacyPage.tsx`를 고친다.
- 제6조 ② 국외 이전 현황에서 "Databricks, Inc. (Neon 데이터베이스 호스팅) / 싱가포르" 행을 뺀다.
- 제9조 저장 위치: "이용자·실적 등 핵심 데이터는 구글 클라우드 국내(서울) 리전"으로 고친다.
- **시행일은 Neon 운영 삭제일**로 한다. 안정화 2주 동안은 Neon에 읽기 전용 사본이 남아 국외 보관이 실제로 끝나지 않았기 때문이다.
- 국외 이전을 줄이는 변경이라 정보주체에게 불리하지 않다. 7일 전 공지로 본다(법무 확인 권장).
- **주의:** Neon 개발·E2E 브랜치가 운영에서 갈라진 사본이면 실제 이용자 정보가 싱가포르에 남는다. §8 결정 2로 함께 정리해야 국외 이전이 실제로 끝난다.

## 7. 비용과 사양 올리기

서울 단가(Cloud Billing Catalog API, 2026-12-03 조회, 730시간/월):

| 사양 | 인스턴스 | +SSD·백업 | 부가세 포함(1,450원/$) |
|---|---|---|---|
| **Micro (시작)** | $10.0 | 약 $14 | **약 2만~2만 5천 원** |
| Small | $33.2 | 약 $37 | 약 6만 원 |
| 전용 1 vCPU · 3.75GB | $64.1 | 약 $68 | 약 11만 원 |

고정 IP 예약 항목($0.013/시간)이 붙으면 월 약 1만 원이 더해질 수 있다. 첫 청구서로 확인한다.

**전용 1 vCPU로 올리는 조건** — 하나라도 걸리면 올린다(재시작 몇 분, 19시 피해서).

- 연결 수가 20을 넘는 일이 생긴다, 또는 `too many connections`가 한 번이라도 난다
- CPU가 버스트 시간에 80%를 넘는 일이 반복된다
- 응답 시간이 Neon 때보다 나빠진다
- 기관과 계약하며 가용성(SLA)을 약속해야 한다 — Micro·Small은 SLA가 없다

사양이 1~2달 고정되면 1년 약정(약 25% 할인)을 검토한다.

## 8. 착수 전에 정할 것

1. **전환 일시** — 안: 2026-12-20(일) 05:00 KST.
2. **개발·E2E DB** — (a) Neon에 남기되 운영 사본을 지우고 시드 데이터만 둔다, (b) 로컬 Docker PostgreSQL로 옮긴다. 둘 다 무료다. 운영 사본이 싱가포르에 남지 않게 하는 것이 핵심이다.
3. **안정화 기간** — 안: 2주. 길수록 되돌리기 쉽지만 처리방침 시행이 늦어진다.
4. **CI 테스트 DB 버전** — `postgres:16` → 운영과 같은 17로 올릴지. 별도 PR로 한다.

## 9. 위험

| 위험 | 대응 |
|---|---|
| Micro 연결 고갈 | §2.1. 리허설에서 부하 확인, 넘치면 사양 올리기 |
| Micro 유지보수 재시작·SLA 없음 | 유지보수 창을 일요일 새벽으로. 계약 시점에 전용 코어로 |
| IAM 누락으로 배포·백업 실패(2026-09 전례) | 1단계에서 운영 동작을 바꾸지 않는 PR로 먼저 확인 |
| 시크릿 `latest`가 새 리비전에만 반영됨 | 전환 시 `deploy_only`로 새 리비전을 만든다 |
| 덤프·복원 버전 불일치 | 0단계에서 버전 확인, `pg_dump`·`pg_restore` 17 사용 |
| 전환 중 예약 작업 충돌 | 03:00 PG 백업 뒤, 04:30 Functions 야간 배치(Firestore만 사용)와 무관한 05:00에 시작 |
| 공개 IP 노출 | 승인 네트워크 없이 커넥터 강제 + SSL. IAM 없이는 접속 불가 |
