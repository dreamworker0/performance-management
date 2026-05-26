import { describe, it, expect, vi, beforeEach } from 'vitest';

// Firebase 모듈 모킹
vi.mock('firebase/firestore', () => ({
    collection: vi.fn(() => ({
        withConverter: vi.fn().mockReturnThis(),
    })),
    query: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    getDocs: vi.fn(),
    addDoc: vi.fn(),
    doc: vi.fn(() => ({ 
        id: 'mock-doc-id',
        withConverter: vi.fn().mockReturnThis(),
        ref: { id: 'mock-doc-id' }
    })),
    getDoc: vi.fn(),
    setDoc: vi.fn(),
    updateDoc: vi.fn(),
    deleteDoc: vi.fn(),
    serverTimestamp: vi.fn(() => new Date()),
    writeBatch: vi.fn(() => ({
        set: vi.fn(),
        update: vi.fn(),
        delete: vi.fn(),
        commit: vi.fn().mockResolvedValue(undefined),
    })),
    runTransaction: vi.fn(),
    getCountFromServer: vi.fn(() => Promise.resolve({
        data: () => ({ count: 10 })
    })),
    onSnapshot: vi.fn(),
}));

vi.mock('../../lib/sentry', () => ({
    captureError: vi.fn(),
}));

vi.mock('firebase/functions', () => ({
    getFunctions: vi.fn(() => ({})),
    httpsCallable: vi.fn(() => vi.fn()),
}));

vi.mock('../../lib/firebase', () => ({
    db: {},
    firebaseFunctions: {},
    auth: { currentUser: null },
    default: {},
}));

import { 
    getDocs, doc as _doc, 
    writeBatch 
} from 'firebase/firestore';
import { captureError } from '../../lib/sentry';

describe('Firestore 유틸리티 함수 - 에러 핸들링 및 롤백 검증', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('deleteOrganization (배치 롤백 검증)', () => {
        it('배치 커밋 실패 시 에러가 전파되고 captureError가 호출된다', async () => {
            const { deleteOrganization } = await import('../../lib/firestore/organizations');
            
            // 유저 0명으로 설정하여 배치 호출까지 가도록 함
             
            vi.mocked(getDocs).mockResolvedValue({ docs: [] } as unknown as Awaited<ReturnType<typeof getDocs>>);
            
            const mockBatch = {
                delete: vi.fn(),
                update: vi.fn(),
                commit: vi.fn().mockRejectedValue(new Error("Firebase Permission Denied")),
            };
             
            vi.mocked(writeBatch).mockReturnValue(mockBatch as unknown as ReturnType<typeof writeBatch>);

            await expect(deleteOrganization('org1')).rejects.toThrow("Firebase Permission Denied");
            
            expect(captureError).toHaveBeenCalledWith(
                expect.any(Error),
                expect.objectContaining({ context: 'deleteOrganization' })
            );
        });
    });
});
