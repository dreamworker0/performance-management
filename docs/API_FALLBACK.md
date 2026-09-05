# API 의존성 리스크 대응 매뉴얼

## 사용 중인 외부 API

| API | 용도 | 대안 |
|-----|------|------|
| 공공데이터 포털 (한국천문연구원) | 공휴일 정보 | Firestore 수동 입력, 하드코딩 |
| 알리고 API (카카오 알림톡) | 기관 승인·리마인드 알림톡 발송 | 직접 카카오 비즈메시지 연동, 이메일(EmailJS) 대체 |

---

## 1. 공휴일 API 장애 대응

### 현재 방어 체계
- **Firestore 캐시 우선**: `system/holidays` 문서에서 먼저 조회
- `syncHolidaysScheduled` Cloud Function이 **매월 1일 06:00 KST**에 API 호출 → Firestore에 저장 (`functions/src/syncHolidays.ts`, `schedule: "0 6 1 * *"`, `timeZone: "Asia/Seoul"`)
- API 실패해도 **기존 Firestore 데이터**로 정상 동작
- **Cloud Run 폴백 라우트**: `GET /api/holiday?solYear=YYYY` (`api/src/routes/holiday.ts`)가 공공데이터 API를 직접 프록시한다. Functions 스케줄러가 죽어 캐시가 낡았을 때 즉시 조회하는 경로다.

> `HOLIDAY_API_KEY`는 **Functions·Cloud Run 양쪽에 모두 필요하다** — 동기화 함수는 Functions에, 폴백 라우트는 Cloud Run에 있다. 한쪽만 설정하면 그쪽 경로만 조용히 죽는다(Cloud Run은 503 + `HOLIDAY_API_KEY 미설정` 로그).

### 장애 시 조치
1. Firestore Console → `system` → `holidays` 문서 확인
2. 수동 입력: 해당 연도의 공휴일을 `{ "YYYY-MM-DD": "공휴일명" }` 형태로 직접 추가
3. 기관별 커스텀 휴일(`organizations/{orgId}/customHolidays`)은 API와 무관

### 최악의 상황
- API 영구 폐기 시: `syncHolidays.ts`에서 대체 API URL로 변경
- 또는 매년 초 공휴일 목록을 수동으로 Firestore에 입력 (연 1회 작업)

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
