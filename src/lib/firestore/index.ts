/**
 * Firestore 함수 통합 re-export
 *
 * 모든 Firestore 관련 함수를 컬렉션별 모듈에서 가져와 통합 export합니다.
 * 기존 `import { ... } from '../lib/firestore'` 구문이 그대로 동작합니다.
 */

// 사용자 (Users)
export {
    getUser,
    createUser,
    leaveOrganization,
    updateUser,
    getOrganizationMembers,
    getOrgMemberCounts,
} from './users';

// 기관 (Organizations)
export {
    createOrganization,
    getOrganization,
    updateOrganization,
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

// 피드백 (Feedbacks)
export {
    createFeedback,
    getAllFeedbacks,
    updateFeedback,
    deleteFeedback,
} from './feedbacks';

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
