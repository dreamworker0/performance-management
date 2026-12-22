/**
 * Cloud Functions 진입점 — 모든 함수는 여기서 export 되어야 배포된다.
 *
 * ## 배포가 "성공"인데 코드가 안 바뀌었을 때 (2026-09-04에 겪음)
 *
 * firebase-tools는 함수마다 `firebase-functions-hash` 라벨을 달아 두고, 그 값이 현재
 * 소스 해시와 같으면 배포를 건너뛰면서 `Skipped (No changes detected)` 로 **성공** 처리한다.
 *
 * 문제는 빌드가 실패했을 때다. 실패한 업데이트도 라벨은 갱신하고 컨테이너만 롤백하므로,
 * 원인을 고친 뒤 재배포해도 firebase가 "이미 배포됨"으로 보고 건너뛴다. 배포는 계속
 * 초록인데 운영에는 옛 코드가 도는 상태로 고착된다.
 *
 * 확인 방법 — updateTime 은 롤백에도 갱신되므로 근거가 못 된다. 실제로 도는 빌드는 이것:
 *   gcloud functions describe <이름> --gen2 --region asia-northeast3  *     --format="value(buildConfig.build)"
 *
 * 풀어내는 법 — functions 소스를 실제로 바꿔 해시를 다르게 만든다.
 * (functions/.env 변경은 해시에 반영되지 않는다 — 확인함)
 */
import { initializeApp } from "firebase-admin/app";
import { setGlobalOptions } from "firebase-functions/v2";

// 시스템 전역 옵션 - 유휴 리소스 절감 및 불필요한 과금 방지
setGlobalOptions({ 
    maxInstances: 10, 
    memory: "512MiB", 
    timeoutSeconds: 120, 
    region: "asia-northeast3",
    concurrency: 80
});

// Firebase Admin 초기화 (모든 다른 모듈보다 먼저 실행되어야 함)
initializeApp();

// Sentry 에러 모니터링 초기화 (initializeApp 이후에 로드)
import "./sentry";

// OCR Functions (autoVerifyDocument는 2026-07-06 org 워크플로 PG 이관으로 폐기.
// 자동 심사는 2026-11-09 Cloud Run applicationAutoVerifyService로 부활했고, 자동 승인·거절
// 알림(메일·알림톡)은 notifyNewApplication이 미러의 autoApproved/autoRejected를 보고 보낸다.
// ocrDocument는 보류 건을 슈퍼관리자 화면에서 다시 분석할 때 쓴다)
export { ocrDocument } from "./ocrDocument";

// 공휴일 프록시(holidayProxy)·동기화 스케줄러(syncHolidaysScheduled)는 2026-10-16 폐기했다
// (Firestore 종결 A3). 전국 공휴일은 Cloud Run /api/holidays 가 PG 에 캐시하고, 알림톡
// 스케줄러는 publicHoliday.ts 로 공공데이터에 직접 묻는다. holidayProxy 는 Hosting 이
// /api/** 를 전부 Cloud Run 으로 보내 원래 아무도 부르지 않았다.



// 데이터 백업 & 야간 배치(자동 퍼지/아카이빙/클린업)
export { backupFirestore } from "./backupFirestore";
export { dailyNightlyBatch } from "./dailyNightlyBatch";

// 기관 신청 이메일 알림
export { notifyNewApplication } from "./notifyNewApplication";

// 기관 승인 이메일 발송 (서버사이드)
export { sendApprovalEmail } from "./sendApprovalEmail";

// 기관 거절 이메일 발송 (서버사이드)
export { sendRejectionEmail } from "./sendRejectionEmail";

// 수동 승인 시 알림톡 발송
export { sendManualApprovalAlimtalk } from "./sendManualApprovalAlimtalk";

// (2026-07-06 users 미러 제거) disableUser·restoreUser·setCustomClaims·joinOrganization·
// trackFirstEmployee·sendAdminNotice·notifyRoleChange·onUserDelete는 Cloud Run API로 이관·폐기.
// 가입=/api/users/join, 복원=/api/users/restore, 공지=/api/notifications/admin-notice,
// 클레임은 API가 쓰기 시점에 직접 설정한다.


// AI에게 물어보기 (FAQ 기반 Gemini 답변)
export { askAI } from "./askAI";

// 슈퍼관리자 API 헬스 체크
export { apiHealthCheck } from "./apiHealthCheck";


// 미활성 기관 일괄 알림톡 발송
export { sendBulkReminder } from "./sendBulkReminder";

// 미활성 기관 발송 스케줄러 (매주 월~금 14시 점검, 주 1회 발송)
export { sendInactiveOrgAlimtalkScheduled } from "./sendInactiveOrgAlimtalkScheduled";

// 디스코드 정기 리포트 및 미활성 알림 스케줄러
export { scheduledDiscordBriefing } from "./discordScheduler";

// (2026-07-06) submitOrgApplication은 POST /api/organizations/applications로 이관.
// Firestore organizations 문서는 API가 유지하는 미러 — notifyNewApplication·알림톡·
// 배치 스케줄러는 미러를 읽으므로 계속 동작한다.
