/**
 * Firestore — 알림 (Notifications) 관련 함수
 */
import {
    doc, updateDoc,
    collection, query, where, getDocs, deleteDoc,
    orderBy, limit, onSnapshot,
    type DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';

// (2026-07-06) createNotification 제거 — 알림 생성은 서버(Cloud Run·Functions)만 한다.
// 클라이언트는 조회·읽음 처리·삭제만 수행한다.

// 알림 목록 조회
export const getNotifications = async (uid: string, limitCount = 20) => {
    try {
        const q = query(
            collection(db, 'notifications'),
            where('targetUid', '==', uid),
            orderBy('createdAt', 'desc'),
            limit(limitCount)
        );
        const snap = await getDocs(q);
        return snap.docs.map(d => ({ id: d.id, ...d.data() }) as DocumentData & { id: string });
    } catch (error) {
        captureError(error as Error, { context: 'getNotifications', uid });
        throw error;
    }
};

// 알림 읽음 처리
export const markNotificationRead = async (notificationId: string) => {
    try {
        await updateDoc(doc(db, 'notifications', notificationId), {
            read: true,
        });
    } catch (error) {
        captureError(error as Error, { context: 'markNotificationRead', notificationId });
        throw error;
    }
};

// 미읽은 알림 실시간 구독
export const subscribeNotifications = (uid: string, callback: (notifications: (DocumentData & { id: string })[]) => void) => {
    const q = query(
        collection(db, 'notifications'),
        where('targetUid', '==', uid),
        where('read', '==', false),
        orderBy('createdAt', 'desc'),
        limit(10)
    );
    return onSnapshot(q, (snap) => {
        const notifications = snap.docs.map(d => ({ id: d.id, ...d.data() }) as DocumentData & { id: string });
        callback(notifications);
    });
};

// 알림 삭제 처리
export const deleteNotification = async (notificationId: string) => {
    try {
        await deleteDoc(doc(db, 'notifications', notificationId));
    } catch (error) {
        captureError(error as Error, { context: 'deleteNotification', notificationId });
        throw error;
    }
};
