# [GUARD-1] 시크릿 평문 차단 가이드

> **미러 대상**: `.claude/hooks/` 시크릿 평문 탐지 hook  
> **적용 대상**: Antigravity 에이전트 자율 점검 (Claude Code hook과 동일한 로직)

---

## 규칙 요약

에이전트가 코드, 설정 파일, 주석을 **생성하거나 수정한 직후**, 아래 패턴이 포함되어 있는지 반드시 자가 점검한다.  
하나라도 탐지되면 **즉시 중단하고 사용자에게 보고**한다.

**시크릿 보관처 (2026-06 기준)**: 운영 원본은 **GCP Secret Manager** (`DATABASE_URL`, `KAKAO_REST_API_KEY`, `SENTRY_DSN_API`, `PII_ENCRYPTION_KEY`), 로컬 개발은 `.env`/`api/.env`(gitignore), CI는 GitHub Secrets(`ENV_FILE`, `FUNCTIONS_ENV_FILE`, `FIREBASE_SERVICE_ACCOUNT`). 이 세 곳 외에 시크릿이 존재하면 위반이다. CI 스캔(gitleaks)의 오탐 처리는 `.gitleaks.toml` 허용 목록으로만 한다.

---

## 탐지 대상 패턴

### 1. 환경변수 직접 리터럴 할당

```
DATABASE_URL=postgres://...
GEMINI_API_KEY=AIza...
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----..."
EMAILJS_SERVICE_ID=service_...
ALIMTALK_PROXY_KEY=...
HOLIDAY_API_KEY=...
CORS_ORIGINS=https://...  ← 민감 도메인 직접 노출
```

금지 위치:
- `src/` 내 `.ts`, `.tsx`, `.js` 파일
- `api/src/` 내 모든 파일
- `functions/src/` 내 모든 파일
- 커밋 대상 `.json`, `.yaml` 파일
- 주석(comment) 내에서도 금지

허용 위치:
- `.env`, `.env.local`, `.env.*.local` (`.gitignore`에 포함된 파일만)
- `.env.local.example` (플레이스홀더 값만, 실제 값 금지)

### 2. PEM 블록

```
-----BEGIN PRIVATE KEY-----
-----BEGIN RSA PRIVATE KEY-----
-----BEGIN CERTIFICATE-----
```

### 3. 하드코딩된 Firebase Admin SDK 키 형태

```json
{
  "type": "service_account",
  "private_key": "-----BEGIN PRIVATE KEY-----..."
}
```

### 4. PostgreSQL(Cloud SQL·Neon) 연결 문자열

```
postgresql://user:password@host/dbname
postgres://user:password@/dbname?host=/cloudsql/...
```

---

## 탐지 시 처리 절차

```
1. 코드 수정 즉시 중단
2. 사용자에게 다음 메시지 보고:

[GUARD-1 경고] 시크릿 평문이 감지되었습니다.
- 위치: {파일 경로} {줄 번호}
- 패턴: {감지된 패턴 요약}
- 조치: 해당 값을 .env.local로 이동하고 process.env.XXX 로 참조하세요.

3. 사용자의 명시적 확인 후에만 다음 단계 진행
```

---

## 올바른 대안 패턴

```typescript
// ❌ 금지 — 시크릿 평문 하드코딩
const apiKey = 'AIzaSyXXXXXXXXXXXXXXXXXXXXXXXXX'

// ✅ 허용 — 환경변수 참조 (Vite 프론트엔드)
const apiKey = import.meta.env.VITE_SOME_PUBLIC_KEY

// ✅ 허용 — 환경변수 참조 (Node.js 백엔드)
const dbUrl = process.env.DATABASE_URL
```

---

## 관련 규칙

- CLAUDE.md 절대 규칙 #5: 민감 정보 금지
- `.agent/agents.md` D12: 특정 UID/이메일 하드코딩 금지
- `.gitignore`: `.env.local`, `*.pem`, `serviceAccountKey.json` 포함 여부 확인
