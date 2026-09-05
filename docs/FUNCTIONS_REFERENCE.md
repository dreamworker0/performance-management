# Cloud Functions 레퍼런스

> **자동 생성 문서** — `scripts/generate-functions-doc.ts`로 생성됨  
> 마지막 업데이트: 2026. 9. 5. AM 10:49:10  
> 총 함수 수: **14개**

---

## 목차

- [📞 onCall (클라이언트 직접 호출)](#oncall)
- [🌐 onRequest (HTTP 요청)](#onrequest)
- [⏰ onSchedule (스케줄)](#onschedule)
- [✏️ Firestore onWrite](#ondocumentwritten)

---

## 📞 onCall (클라이언트 직접 호출)

> 총 7개

### `ocrDocument`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/ocrDocument.ts` |
| **설명** | 사업자등록증/고유번호증 이미지를 OCR하여 기관명, 사업자번호, 주소 추출 |
| **인증** | 인증 필수 |
| **요청 파라미터** | `{ imageBase64: string, mimeType: string }` |
| **반환값** | `{ orgName: string, bizNumber: string, address: string }` |

### `sendManualApprovalAlimtalk`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/sendManualApprovalAlimtalk.ts` |
| **설명** | 수동 승인 시 신청자에게 카카오 알림톡 발송 |
| **인증** | superAdmin |

### `sendApprovalEmail`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/sendApprovalEmail.ts` |
| **설명** | 기관 승인 이메일 서버사이드 발송 |
| **인증** | superAdmin |

### `sendRejectionEmail`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/sendRejectionEmail.ts` |
| **설명** | 기관 거절 이메일 서버사이드 발송 |
| **인증** | superAdmin |

### `askAI`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/askAI.ts` |
| **설명** | FAQ 기반 Gemini AI 답변 (앱 내 "AI에게 물어보기" 기능) |
| **인증** | 인증 필수 |
| **요청 파라미터** | `{ question: string }` |
| **반환값** | `{ answer: string, faqId: string | null, confidence: number }` |

### `apiHealthCheck`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/apiHealthCheck.ts` |
| **설명** | 외부 API(Gemini, 공공데이터포털, 알림톡, Discord) 및 Firestore·Auth·Storage 연결 상태 종합 점검 |
| **인증** | superAdmin |
| **반환값** | `{ status: "ok" | "degraded", services: Record<string, boolean> }` |

### `sendBulkReminder`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/index.ts (inline)` |
| **설명** | 미활성 기관(직원 0명)에게 알림톡 일괄 발송 |
| **인증** | superAdmin |
| **반환값** | `{ sentCount, failCount, noPhoneCount, results }` |

---

## 🌐 onRequest (HTTP 요청)

> 총 1개

### `holidayProxy`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/holidayProxy.ts` |
| **설명** | 공공데이터포털 공휴일 API 프록시. API 키를 서버에서 관리. |
| **인증** | 없음 (공개 API) |

---

## ⏰ onSchedule (스케줄)

> 총 5개

### `syncHolidaysScheduled`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/syncHolidays.ts` |
| **설명** | 공휴일 데이터를 공공데이터포털에서 주기적으로 동기화하여 Firestore에 저장 |
| **인증** | 시스템 자동 실행 |
| **비고** | schedule: "0 6 1 * *" (매월 1일 06:00 KST) |

### `backupFirestore`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/backupFirestore.ts` |
| **설명** | Firestore 전체 데이터를 Cloud Storage에 자동 백업 |
| **인증** | 시스템 자동 실행 |

### `dailyNightlyBatch`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/dailyNightlyBatch.ts` |
| **설명** | 매일 야간 배치 — 미사용 기관 자동 퍼지, 오래된 데이터 아카이빙, 처리 완료된 신청 증명서 이미지 정리 등 정리 작업 일괄 실행 |
| **인증** | 시스템 자동 실행 |

### `sendInactiveOrgAlimtalkScheduled`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/sendInactiveOrgAlimtalkScheduled.ts` |
| **설명** | 매주 월~금 14시 미활성 기관 점검 및 주 1회 알림톡 발송 |
| **인증** | 시스템 자동 실행 |

### `scheduledDiscordBriefing`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/discordScheduler.ts` |
| **설명** | 정기 Discord 브리핑 및 미활성 기관 알림 |
| **인증** | 시스템 자동 실행 |

---

## ✏️ Firestore onWrite

> 총 1개

### `notifyNewApplication`

| 항목 | 내용 |
|------|------|
| **파일** | `functions/src/notifyNewApplication.ts` |
| **설명** | 기관 신청(pending)/승인(approved)/거절(rejected) 상태 변화 시 이메일 및 Discord 알림 발송 |
| **인증** | 시스템 자동 실행 (Firestore 트리거) |

---

## 업데이트 방법

새 함수를 추가하거나 변경했을 때:

```bash
npx ts-node scripts/generate-functions-doc.ts
```

또는 `scripts/generate-functions-doc.ts`의 `FUNCTIONS` 배열에 항목을 추가 후 실행.
