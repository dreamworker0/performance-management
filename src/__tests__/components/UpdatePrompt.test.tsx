/**
 * 새 버전 적용 시점 — 입력 중이면 미룬다.
 *
 * 새 서비스 워커를 감지하면 곧바로 적용하고 페이지를 새로고침했다. 배포가 있는 날
 * 상담 기록을 쓰던 직원은 확인 없이 쓰던 내용을 잃었다(상담 폼에는 이탈 확인도 없었다).
 * 입력 중인 화면(useUnsavedGuard 표시)이 있으면 그것이 사라질 때까지 적용을 미룬다.
 */
import { render, cleanup, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type RegisterOptions = { onNeedRefresh?: () => void };
const { registerSW, updateSW, captured } = vi.hoisted(() => {
    const updateSW = vi.fn().mockResolvedValue(undefined);
    const captured: { options: RegisterOptions | null } = { options: null };
    const registerSW = vi.fn((options: RegisterOptions) => {
        captured.options = options;
        return updateSW;
    });
    return { registerSW, updateSW, captured };
});
vi.mock('virtual:pwa-register', () => ({ registerSW }));

import UpdatePrompt from '../../components/common/UpdatePrompt';
import { useUnsavedStore } from '../../hooks/useUnsavedGuard';

beforeEach(() => {
    updateSW.mockClear();
    captured.options = null;
    useUnsavedStore.setState({ sources: new Map() });
});
afterEach(() => cleanup());

function needRefresh() {
    act(() => captured.options!.onNeedRefresh!());
}

describe('UpdatePrompt — 새 버전 적용 시점', () => {
    it('입력 중인 화면이 없으면 바로 적용한다', () => {
        render(<UpdatePrompt />);
        needRefresh();
        expect(updateSW).toHaveBeenCalledWith(true);
    });

    it('입력 중이면 미루고, 입력 표시가 모두 사라지면 그때 적용한다', () => {
        render(<UpdatePrompt />);
        act(() => useUnsavedStore.getState().mark('form-1', '상담 기록'));

        needRefresh();
        expect(updateSW).not.toHaveBeenCalled();

        // 다른 화면이 하나 더 열렸다 닫혀도, 처음 화면이 아직 입력 중이면 기다린다.
        act(() => useUnsavedStore.getState().mark('form-2', '실적 입력'));
        act(() => useUnsavedStore.getState().clear('form-2'));
        expect(updateSW).not.toHaveBeenCalled();

        act(() => useUnsavedStore.getState().clear('form-1'));
        expect(updateSW).toHaveBeenCalledTimes(1);
        expect(updateSW).toHaveBeenCalledWith(true);
    });

    it('미루는 중에 새 버전 감지가 또 와도 한 번만 적용한다', () => {
        render(<UpdatePrompt />);
        act(() => useUnsavedStore.getState().mark('form-1', '상담 기록'));

        needRefresh();
        needRefresh();
        act(() => useUnsavedStore.getState().clear('form-1'));

        expect(updateSW).toHaveBeenCalledTimes(1);
    });

    it('미루는 중에 화면을 떠나면(언마운트) 구독을 풀고 적용하지 않는다', () => {
        const { unmount } = render(<UpdatePrompt />);
        act(() => useUnsavedStore.getState().mark('form-1', '상담 기록'));
        needRefresh();

        unmount();
        act(() => useUnsavedStore.getState().clear('form-1'));

        expect(updateSW).not.toHaveBeenCalled();
    });
});
