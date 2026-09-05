import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// ── Mocks ──
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'emp1' },
        userData: { organizationId: 'org1', name: '김직원' },
    }),
}));

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ). 이전 useToast 목은 팩토리가 값을
// 즉시 읽지 않고 호출 시점에 읽어서 우연히 피해 가던 형태였다.
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

vi.mock('../../lib/firestore', () => ({
    updateUser: vi.fn().mockResolvedValue({}),
}));

const mockGetToken = vi.fn().mockResolvedValue('mock-fcm-token');
const mockOnMessage = vi.fn().mockReturnValue(() => {});
vi.mock('firebase/messaging', () => ({
    getToken: (...args: unknown[]) => mockGetToken(...args),
    onMessage: (...args: unknown[]) => mockOnMessage(...args),
}));

vi.mock('../../lib/firebase', () => ({
    getMessagingInstance: vi.fn().mockResolvedValue({}),
}));

// VAPID_KEY 모킹
vi.stubEnv('VITE_FIREBASE_VAPID_KEY', 'test-vapid-key');

import useNotification from '../../hooks/useNotification';

describe('useNotification', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('초기 상태가 올바르다', () => {
        const { result } = renderHook(() => useNotification());

        expect(result.current.token).toBeNull();
        expect(typeof result.current.requestPermission).toBe('function');
    });

    it('Notification API가 없는 환경에서 requestPermission이 안전하게 처리된다', async () => {
        // Notification API가 없는 환경 시뮬레이션
        const originalNotification = globalThis.Notification;
        // @ts-expect-error — 테스트를 위해 삭제
        delete globalThis.Notification;

        const { result } = renderHook(() => useNotification());

        await act(async () => {
            const token = await result.current.requestPermission();
            expect(token).toBeNull();
        });

        expect(mockToast).toHaveBeenCalledWith(
            '이 브라우저에서는 푸시 알림을 지원하지 않습니다.', { icon: '⚠️' });

        // 원복
        if (originalNotification) {
            globalThis.Notification = originalNotification;
        }
    });

    it('return 값에 필수 속성이 포함된다', () => {
        const { result } = renderHook(() => useNotification());

        expect(result.current).toHaveProperty('permission');
        expect(result.current).toHaveProperty('token');
        expect(result.current).toHaveProperty('requestPermission');
        expect(result.current).toHaveProperty('isSupported');
    });
});
