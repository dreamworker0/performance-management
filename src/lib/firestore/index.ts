/**
 * Firestore 함수 통합 re-export
 *
 * 모든 Firestore 관련 함수를 컬렉션별 모듈에서 가져와 통합 export합니다.
 * 기존 `import { ... } from '../lib/firestore'` 구문이 그대로 동작합니다.
 */

// 사용자 (Users) — 정본은 PostgreSQL(API). Firestore가 정본인 예외 필드만 남는다.
// 소속·역할·상태·멤버 조회는 src/lib/api/users.ts를 사용한다.
export {
    updateUser,
    getOrgAdminUserIds,
} from './users';

// 기관 (Organizations)
export {
    createOrganization,
    getOrganization,
    updateOrganization,
    updateOrgCoordinates,
    deleteOrganization,
    permanentDeleteOrganization,
    restoreOrganization,
    getPendingOrganizations,
    getRejectedOrganizations,
    getDeletedOrganizations,
    getApprovedOrganizations,
    approveOrganization,
    rejectOrganization,
    generateInviteCode,
    findOrganizationByInviteCode,
    regenerateInviteCode,
} from './organizations';

// 알림 (Notifications)
export {
    createNotification,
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



// 슈퍼관리자 관리
export {
    getSuperAdmins,
    getUserByEmail,
    addSuperAdmin,
    removeSuperAdmin,
} from './superAdmin';

// 사전등록 직원 (PreRegistered)
export {
    getPreRegisteredEmployees,
    addPreRegisteredEmployee,
    deletePreRegisteredEmployee,
} from './preRegistered';
