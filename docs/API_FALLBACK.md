# API 의존성 리스크 대응 매뉴얼

## 사용 중인 외부 API

| API | 용도 | 대안 |
|-----|------|------|
| 공공데이터 포털 (한국천문연구원) | 공휴일 정보 | PG `holidays` 수동 입력, 하드코딩 |
| 알리고 API (카카오 알림톡) | 기관 승인·리마인드 알림톡 발송 | 직접 카카오 비즈메시지 연동, 이메일(EmailJS) 대체 |

---

## 1. 공휴일 API 장애 대응

### 현재 방어 체계 (2026-10-16~, Firestore 종결 A3)
- **PG 캐시 우선**: `GET /api/holidays?year=YYYY` (`api/src/services/holidayService.ts`)가 PG `holidays`에서 답한다. 연도별로 7일이 지났으면(`holiday_years.fetchedAt`) 공공데이터에서 다시 받아 그 연도를 통째로 바꾼다. 아직 발표 전이라 0건인 연도는 하루 뒤 다시 본다. 스케줄러는 없다(예전 `syncHolidaysScheduled` 폐기)
- API 실패해도 **기존 PG 데이터**로 정상 동작(오래됐어도 준다). 결과 코드가 `00`이 아닌 응답은 실패로 보고 캐시하지 않는다
- 알림톡 스케줄러(Functions `sendInactiveOrgAlimtalkScheduled`)는 `functions/src/publicHoliday.ts`로 그 달 공휴일을 공공데이터에 직접 묻는다. 실패하면 발송을 진행한다
- 옛 `GET /api/holiday?solYear=YYYY`(원본 중계)는 옛 화면(PWA 캐시) 호환으로 남아 있다

> 공휴일 API 키는 **Functions·Cloud Run 양쪽에 모두 필요하다** — 공휴일 캐시는 Cloud Run에, 알림톡 공휴일 판단은 Functions에 있다. 한쪽만 설정하면 그쪽 경로만 조용히 죽는다(Cloud Run은 503).

### 장애 시 조치
1. PG `holidays`·`holiday_years`에서 해당 연도 확인(`npm run api:db:studio` 또는 SQL)
2. 수동 입력: `holidays`에 (date 'YYYY-MM-DD', name, year)를 넣고 `holiday_years.fetchedAt`을 먼 미래로 두면 외부 API로 덮어쓰지 않는다
3. 기관 휴일(PG `custom_holidays`)은 API와 무관

### 최악의 상황
- API 영구 폐기 시: `api/src/services/holidayService.ts`·`functions/src/publicHoliday.ts`의 URL을 대체 API로 변경
- 또는 매년 초 공휴일 목록을 수동으로 PG에 입력 (연 1회 작업, 위 2번처럼 fetchedAt 고정)

---

## 2. 알림톡 API (알리고) 장애 대응

### 현재 방어 체계
- **PHP 프록시 패턴**: Cafe24 호스팅의 PHP 프록시를 경유하여 알리고 API로 전송. API 키가 Cloud Functions에 직접 노출되지 않음
- **환경변수 분리**: `ALIMTALK_PROXY_URL`, `ALIMTALK_PROXY_TOKEN`으로 프록시 URL과 인증 토큰 분리 관리
- **에러 로깅**: 발송 실패 시 상세 에러 로그 기록, 일괄 발송 시 개별 실패 건만 카운트 (전체 실패 방지)

### 장애 시 조치
1. 알리고 관리자 페이지(https://smartsms.aligo.in)에서 API 상태 확인
2. Cafe24 PHP 프록시 파일 정상 동작 여부 확인
3. 알리고 API 인증키/발신 프로필 만료 여부 → 알리고 콘솔에서 갱신
4. `functions/.env`의 `ALIMTALK_PROXY_URL`, `ALIMTALK_PROXY_TOKEN` 값 확인

### 사용자 영향
- 기관 승인/리마인드 알림톡이 발송되지 않음 → **이메일 알림은 별도 경로(EmailJS)로 정상 동작**
- 서비스 핵심 기능(실적 입력·조회·통계)에는 영향 없음

---

## 비상 연락처

| 서비스 | 문의 |
|--------|------|
| 공공데이터 포털 | https://www.data.go.kr → 문의하기 |
| 알리고 (알림톡) | https://smartsms.aligo.in → 고객센터 |
