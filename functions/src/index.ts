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

// OCR Functions (autoVerifyDocument는 2026-07-06 org 워크플로 PG 이관으로 폐기 —
// 자동심사 대신 전건 수동 심사 + 슈퍼관리자 화면의 AI 재분석(ocrDocument)로 보조)
export { ocrDocument } from "./ocrDocument";

// Holiday Proxy
export { holidayProxy } from "./holidayProxy";

// Holiday Sync Scheduler (매월 1일 06:00 KST 실행)
export { syncHolidaysScheduled } from "./syncHolidays";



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
