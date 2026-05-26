/**
 * preRegistered.ts — 사전등록 직원 Firestore CRUD 함수
 * (D9 준수: 컴포넌트/훅에서 Firestore 직접 호출 대신 이 모듈을 import)
 */
import { collection, addDoc, getDocs, deleteDoc, doc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';

export interface PreRegisteredEmployee {
    id: string;
    name: string;
    email: string;
    teamId?: string | null;
    createdAt: unknown;
}

/** 사전등록 직원 목록 조회 */
export async function getPreRegisteredEmployees(organizationId: string): Promise<PreRegisteredEmployee[]> {
    const snap = await getDocs(collection(db, 'organizations', organizationId, 'preRegistered'));
    return snap.docs.map(d => ({
        id: d.id,
        ...d.data(),
    } as PreRegisteredEmployee));
}

/** 사전등록 직원 추가 */
export async function addPreRegisteredEmployee(
    organizationId: string,
    data: { name: string; email: string; teamId?: string | null },
): Promise<string> {
    const ref = await addDoc(collection(db, 'organizations', organizationId, 'preRegistered'), {
        name: data.name,
        email: data.email,
        teamId: data.teamId || null,
        createdAt: serverTimestamp(),
    });
    return ref.id;
}

/** 사전등록 직원 삭제 */
export async function deletePreRegisteredEmployee(
    organizationId: string,
    preRegId: string,
): Promise<void> {
    await deleteDoc(doc(db, 'organizations', organizationId, 'preRegistered', preRegId));
}
