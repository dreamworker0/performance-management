---
name: add-cloud-function
description: functions/src/ 디렉터리에 새 Cloud Function을 추가하고 index.ts에 등록하는 패턴 가이드
---

# Cloud Function 추가 스킬

## functions/src/ 디렉터리 구조

Cloud Functions는 **사이드이펙트 전용**(신청·승인 알림, OCR, 공휴일 동기화, Firestore 백업·야간 배치, AI 질의·헬스체크)이다. 비즈니스 CRUD·신규 도메인 데이터는 여기서 다루지 않고 Cloud Run API로 보낸다 ([add-api-route 스킬](../add-api-route/SKILL.md), [CLAUDE.md](../../../CLAUDE.md) 참고).

**가입·승인 워크플로와 Custom Claims 설정, FCM 발송, 관리자 공지는 여기 없다** — 2026-07-06에 Cloud Run으로 이관됐다. 클레임은 API가 쓰기 시점에 직접 설정한다.

아래 트리는 2026-09-12 기준 실제 파일이다. **정본은 언제나 `functions/src/index.ts`이고, 현재 export는 14개다** — 트리를 믿기 전에 진입점을 먼저 연다.

```
functions/
├── src/
│   ├── index.ts                     ← 엔트리 (14개 re-export). 여기 없으면 배포되지 않는다.
│   │
│   ├── helpers.ts                   ← 공통 유틸 (구조화 로깅, 에러 래퍼, 스케줄러 하트비트)
│   ├── sentry.ts                    ← Sentry 초기화
│   ├── constants.ts                 ← 공용 상수
│   ├── rateLimit.ts                 ← Firestore 기반 레이트리밋 (_rateLimits)
│   ├── verifyHelpers.ts             ← 검증 헬퍼
│   ├── createAuthenticatedProxy.ts  ← 인증 프록시 생성기 (holidayProxy가 쓴다)
│   ├── discord.ts                   ← 디스코드 웹훅 전송
│   ├── sendAlimtalk.ts              ← 알림톡 전송 + 이름·번호 마스킹
│   ├── escapeHtml.ts                ← 이메일 본문 이스케이프
│   ├── faqData.ts                   ← askAI가 참조하는 FAQ
│   │
│   ├── ocrDocument.ts               ← onCall (고유번호증 OCR)
│   ├── askAI.ts                     ← onCall (FAQ 기반 Gemini 답변)
│   ├── apiHealthCheck.ts            ← onCall (슈퍼관리자 외부 API 헬스 체크)
│   ├── sendApprovalEmail.ts         ← onCall (기관 승인 이메일)
│   ├── sendRejectionEmail.ts        ← onCall (기관 거절 이메일)
│   ├── sendManualApprovalAlimtalk.ts← onCall (수동 승인 알림톡)
│   ├── sendBulkReminder.ts          ← onCall (미활성 기관 일괄 알림톡)
│   │
│   ├── notifyNewApplication.ts      ← onDocumentWritten (organizations/{orgId} → 신청 알림)
│   ├── holidayProxy.ts              ← HTTP 프록시 (공휴일 조회)
│   │
│   ├── syncHolidays.ts              ← 스케줄 "0 6 1 * *" (매월 1일 06:00 KST)
│   ├── backupFirestore.ts           ← 스케줄 "0 18 * * *" (KST 03:00, Firestore 백업)
│   ├── dailyNightlyBatch.ts         ← 스케줄 "30 19 * * *" (KST 04:30, 자동 퍼지·증빙 이미지 정리)
│   ├── sendInactiveOrgAlimtalkScheduled.ts ← 스케줄 "0 14 * * 1-5" (주 1회 발송, 중복 방지 로그)
│   ├── discordScheduler.ts          ← 스케줄 "0 9 * * *" (매일, 월요일엔 주간 리포트)
│   │
│   └── __tests__/                   ← Cloud Functions 테스트
├── package.json                     ← Node 22, firebase-functions v7, firebase-admin v14, TypeScript
└── tsconfig.json
```

> 정기 스케줄러(Cron/Pub-Sub) 잡을 새로 추가한다면 [add-scheduler-job 스킬](../add-scheduler-job/SKILL.md)에 전용 절차가 있다.

## 함수 유형별 템플릿

### 1. onCall 함수

```ts
// newFunction.ts
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";

const db = getFirestore();

export const myFunction = onCall(
    {
        region: "asia-northeast3",
        // 필요 시: memory: "512MiB", timeoutSeconds: 60
    },
    async (request) => {
        // 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { param1, param2 } = request.data;

        try {
            // 비즈니스 로직
            return { success: true };
        } catch (err: unknown) {
            console.error("myFunction 실패:", (err as Error).message);
            throw new HttpsError("internal", "처리에 실패했습니다.");
        }
    }
);
```

### 2. HTTP 함수 (onRequest)

```ts
// newFunction.ts
import { onRequest } from "firebase-functions/v2/https";
import { wrapHttps } from "./helpers";

export const myFunction = onRequest(
    {
        region: "asia-northeast3",
        cors: true,
    },
    wrapHttps("myFunction", async (req, res) => {
        // 비즈니스 로직
        res.json({ success: true });
    })
);
```

### 3. 스케줄 함수 (onSchedule)

```ts
// 방법 A: 모듈에서 직접 onSchedule 래핑
import { onSchedule } from "firebase-functions/v2/scheduler";

export const myScheduledFn = onSchedule(
    {
        schedule: "every 1 hours",
        timeZone: "Asia/Seoul",
        retryCount: 0,
    },
    async () => {
        // 비즈니스 로직
    }
);

// 방법 B: 로직 함수만 export, index.ts에서 onSchedule 래핑
export async function myScheduledLogic(): Promise<void> {
    // 비즈니스 로직
}
```

### 4. Firestore 트리거

```ts
import { onDocumentCreated } from "firebase-functions/v2/firestore";

export const onItemCreated = onDocumentCreated(
    "collectionName/{docId}",
    async (event) => {
        const data = event.data?.data();
        const docId = event.params.docId;

        if (!data) return;

        try {
            // 비즈니스 로직
            console.log("처리 완료:", docId);
        } catch (err: unknown) {
            console.error("처리 실패:", docId, (err as Error).message);
        }
    }
);
```

## index.ts 등록 절차

새 파일을 만들었으면 `index.ts`에서 re-export합니다:

```ts
// 섹션 주석으로 그룹핑
// 새 기능 이름
export { myFunction } from "./newFunction";
```

> ⚠️ `index.ts`에서 export하지 않으면 배포되지 않는다.

## helpers.ts 활용

공통 유틸리티를 적극 활용한다:

```ts
import { log, wrapHttps, wrapHandler } from "./helpers";

// 구조화 로깅 (Cloud Logging severity 기반 필터링)
log("INFO", "myFunction", "처리 시작", { userId: "abc" });
log("ERROR", "myFunction", "실패", { stack: error.stack });

// HTTP 핸들러 에러 자동 래핑
wrapHttps("myFunction", async (req, res) => { ... });

// onCall/트리거 핸들러 에러 자동 래핑
wrapHandler("myFunction", async (...args) => { ... });
```

## 환경변수

API 키 등은 `functions/.env` 파일에 추가합니다:

```bash
# functions/.env
MY_API_KEY=abcdef123456
```

코드에서 사용:
```ts
const apiKey = process.env.MY_API_KEY;
```

## 주의사항

1. **TypeScript ESM**: `import/export` 사용 (CommonJS 아님)
2. **리전**: `asia-northeast3` (서울) 고정
3. **Node 버전**: 22 (package.json `engines.node`로 지정)
4. **Firebase Admin**: `index.ts`에서 한 번만 `initializeApp()`. 개별 모듈에서는 `getFirestore()`, `getAuth()` 등만 호출
5. **에러 타입**: `catch (err: unknown)` → `(err as Error).message` 패턴
6. **CORS**: HTTP 함수는 `cors: true` 옵션 사용

## 배포 및 검증

```bash
# Functions만 배포 — 절차·검증은 워크플로 참고
firebase deploy --only functions

# 로그 확인
firebase functions:log --limit 50
```

- 배포 절차: [workflows/deploy-functions.md](../../workflows/deploy-functions.md) (Functions 단독), [workflows/deploy.md](../../workflows/deploy.md) (통합 배포)
- master push 자동 배포·모니터링·롤백: [workflows/push-deploy.md](../../workflows/push-deploy.md)
- 로그 조회·트러블슈팅: [workflows/logs.md](../../workflows/logs.md)
