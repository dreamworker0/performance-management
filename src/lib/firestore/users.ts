/**
 * Firestore — 사용자 (Users) 관련 함수
 *
 * 사용자 도메인의 정본은 PostgreSQL(Cloud Run API)이다. Firestore users/{uid}는
 * Custom Claims 트리거(setCustomClaims)·기관 승인 워크플로가 읽는 파생 미러이며,
 * 소속·역할·상태 변경은 반드시 API를 통한다(서버가 미러를 함께 갱신).
 * 이 모듈에 남는 것은 Firestore가 정본인 예외 필드뿐이다:
 *   - fcmToken (FCM 도메인 — updateUser)
 *   - 승인 워크플로의 admin 조회 (getOrgAdminUserIds)
 * 자세한 경계는 docs/FIRESTORE_BOUNDARY.md 참고.
 */
import {
    doc, updateDoc,
    collection, query, where, getDocs,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { User } from '../../types/user';
import { captureError } from '../sentry';

// 사용자 정보 수정 — fcmToken 등 Firestore가 정본인 필드 전용.
// 소속(organizationId)·역할(role)·상태(status)는 rules가 클라이언트 쓰기를 차단하며,
// API(PATCH /users/...)를 통해야 한다.
export const updateUser = async (uid: string, data: Partial<User>) => {
    try {
        await updateDoc(doc(db, 'users', uid), data);
    } catch (error) {
        captureError(error, { context: 'updateUser', uid, data });
        throw error;
    }
};

// 기관의 admin 역할 사용자 uid 목록 조회 (기관 승인 흐름에서 사용)
export const getOrgAdminUserIds = async (orgId: string): Promise<string[]> => {
    try {
        const q = query(
            collection(db, 'users'),
            where('organizationId', '==', orgId),
            where('role', '==', 'admin')
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => d.id);
    } catch (error) {
        captureError(error, { context: 'getOrgAdminUserIds', orgId });
        throw error;
    }
};
