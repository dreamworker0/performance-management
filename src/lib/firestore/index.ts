/**
 * Firestore 함수 통합 re-export
 *
 * 모든 Firestore 관련 함수를 컬렉션별 모듈에서 가져와 통합 export합니다.
 * 기존 `import { ... } from '../lib/firestore'` 구문이 그대로 동작합니다.
 */

// 사용자 (Users) — Firestore users 컬렉션 제거됨(2026-07-06).
// 정본은 PostgreSQL: 모든 사용자 조회·수정은 src/lib/api/users.ts를 사용한다.

// 기관 (Organizations) — Firestore 직접 접근 제거됨(2026-07-06 워크플로 PG 이관).
// 정본은 PostgreSQL: 모든 기관 조회·수정은 src/lib/api/organizations.ts를 사용한다.
// Firestore organizations 문서는 서버(API)가 유지하는 미러 — 클라이언트는 읽지 않는다.

// 알림 (Notifications) — 생성은 서버 전용, 클라이언트는 조회·읽음·삭제만
export {
    getNotifications,
    markNotificationRead,
    subscribeNotifications,
    deleteNotification,
} from './notifications';

// 커스텀 휴일 (Custom Holidays)
export {
    getCustomHolidays,
    addCustomHoliday,
    deleteCustomHoliday,
} from './holidays';



// 사전등록 직원 (PreRegistered)
export {
    getPreRegisteredEmployees,
    addPreRegisteredEmployee,
    deletePreRegisteredEmployee,
} from './preRegistered';
// 타입도 함께 내보낸다 — 사전등록 항목을 PG User와 구분해 다루기 위해 필요하다.
// (구분이 없어 `pre as User` 캐스팅이 생기고 직원 수정 API로 넘어갔다)
export type { PreRegisteredEmployee } from './preRegistered';
