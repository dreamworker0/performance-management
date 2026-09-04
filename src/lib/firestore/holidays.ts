/**
 * Firestore — 커스텀 휴일 (Custom Holidays) 관련 함수
 */
import {
    doc, deleteDoc, getDoc,
    collection, query, getDocs, addDoc,
    orderBy, serverTimestamp,
    type DocumentData,
} from 'firebase/firestore';
import { db } from '../firebase';
import { captureError } from '../sentry';

/**
 * 전국 공휴일 캐시 — system/holidays 문서의 연도별 맵.
 * Functions의 syncHolidaysScheduled가 채워 둔다. 해당 연도가 없으면 null을 돌려주고,
 * 호출부(lib/holidayApi.ts)가 공공데이터 API로 폴백한다.
 */
export const getSystemHolidays = async (year: number): Promise<Record<string, string> | null> => {
    const snap = await getDoc(doc(db, 'system', 'holidays'));
    if (!snap.exists()) return null;

    const forYear = (snap.data() as Record<string, unknown>)[String(year)];
    return forYear ? (forYear as Record<string, string>) : null;
};

// 기관 커스텀 휴일 목록 조회
export const getCustomHolidays = async (orgId: string) => {
    const q = query(
        collection(db, 'organizations', orgId, 'customHolidays'),
        orderBy('date', 'asc')
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }) as DocumentData & { id: string });
};

// 커스텀 휴일 추가
export const addCustomHoliday = async (orgId: string, data: Record<string, unknown>) => {
    try {
        const docRef = await addDoc(collection(db, 'organizations', orgId, 'customHolidays'), {
            ...data,
            createdAt: serverTimestamp(),
        });
        return docRef.id;
    } catch (error) {
        captureError(error as Error, { context: 'addCustomHoliday', orgId, data });
        throw error;
    }
};

// 커스텀 휴일 삭제
export const deleteCustomHoliday = async (orgId: string, holidayId: string) => {
    try {
        await deleteDoc(doc(db, 'organizations', orgId, 'customHolidays', holidayId));
    } catch (error) {
        captureError(error as Error, { context: 'deleteCustomHoliday', orgId, holidayId });
        throw error;
    }
};
