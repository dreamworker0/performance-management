/**
 * mealServiceLogs — 식단 운영일지 Firestore CRUD
 * 영양사가 입력한 급식 일지 데이터 관리
 */
import {
    collection, doc, addDoc, updateDoc, deleteDoc,
    query, where, orderBy, getDocs, serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { MealServiceLog, CreateMealServiceLogData } from '../../types/mealServiceLog';

const COL = 'mealServiceLogs';

/** 일지 생성 */
export async function createMealServiceLog(
    data: CreateMealServiceLogData,
): Promise<string> {
    const docRef = await addDoc(collection(db, COL), {
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
    });
    return docRef.id;
}

/** 일지 수정 */
export async function updateMealServiceLog(
    id: string,
    data: Partial<Pick<MealServiceLog, 'menu' | 'photoUrls' | 'personnel' | 'issues' | 'unreceivedReason' | 'notes'>>,
): Promise<void> {
    await updateDoc(doc(db, COL, id), {
        ...data,
        updatedAt: serverTimestamp(),
    });
}

/** 일지 삭제 */
export async function deleteMealServiceLog(id: string): Promise<void> {
    await deleteDoc(doc(db, COL, id));
}

/** 일지 목록 조회 (조직 격리) */
export async function getMealServiceLogs(organizationId: string): Promise<MealServiceLog[]> {
    const q = query(
        collection(db, COL),
        where('organizationId', '==', organizationId),
        orderBy('date', 'desc'),
    );
    const snap = await getDocs(q);
    return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate?.()?.toISOString?.() ?? d.data().createdAt ?? '',
        updatedAt: d.data().updatedAt?.toDate?.()?.toISOString?.() ?? d.data().updatedAt ?? '',
    } as MealServiceLog));
}

/** 같은 날짜 + 같은 사업 + 같은 작성자의 기존 일지 조회 (중복 방지용) */
export async function findExistingLog(
    organizationId: string,
    categoryId: string,
    date: string,
    createdById: string,
): Promise<MealServiceLog | null> {
    const q = query(
        collection(db, COL),
        where('organizationId', '==', organizationId),
        where('categoryId', '==', categoryId),
        where('date', '==', date),
        where('createdById', '==', createdById),
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const d = snap.docs[0];
    return {
        id: d.id,
        ...d.data(),
        createdAt: d.data().createdAt?.toDate?.()?.toISOString?.() ?? d.data().createdAt ?? '',
        updatedAt: d.data().updatedAt?.toDate?.()?.toISOString?.() ?? d.data().updatedAt ?? '',
    } as MealServiceLog;
}
