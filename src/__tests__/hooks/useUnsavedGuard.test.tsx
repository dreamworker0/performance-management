import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import {
    useUnsavedGuard,
    useUnsavedStore,
    unsavedLabels,
    confirmLeaveUnsaved,
    confirmDiscardInput,
} from '../../hooks/useUnsavedGuard';
import { useConfirmStore } from '../../store/useConfirmStore';

function Form({ dirty, label = '실적 일괄 등록' }: { dirty: boolean; label?: string }) {
    useUnsavedGuard(dirty, label);
    return <div>폼</div>;
}

beforeEach(() => {
    useUnsavedStore.setState({ sources: new Map() });
});

// 입력하던 것이 아무 말 없이 사라지는 일을 막는다. 대신 헛경고도 내지 않아야 한다.
describe('useUnsavedGuard', () => {
    it('입력 중이 아니면 아무것도 등록하지 않는다', () => {
        render(<Form dirty={false} />);
        expect(unsavedLabels()).toEqual([]);
    });

    it('입력 중이면 화면 이름을 등록한다', () => {
        render(<Form dirty />);
        expect(unsavedLabels()).toEqual(['실적 일괄 등록']);
    });

    it('저장해서 입력 중이 아니게 되면 곧바로 등록이 풀린다', () => {
        const { rerender } = render(<Form dirty />);
        expect(unsavedLabels()).toHaveLength(1);

        rerender(<Form dirty={false} />);
        expect(unsavedLabels()).toEqual([]);
    });

    it('화면을 닫으면 표시가 남지 않는다 — 다음 이동에서 헛경고가 뜨면 안 된다', () => {
        const { unmount } = render(<Form dirty />);
        unmount();
        expect(unsavedLabels()).toEqual([]);
    });

    it('두 곳이 동시에 입력 중이면 둘 다 센다', () => {
        render(
            <>
                <Form dirty label="실적 일괄 등록" />
                <Form dirty label="이용자 등록" />
            </>,
        );
        expect(unsavedLabels()).toHaveLength(2);
        expect(unsavedLabels()).toContain('이용자 등록');
    });

    it('입력 중에는 새로고침·탭 닫기도 브라우저가 한 번 묻게 한다', () => {
        const fire = () => {
            const e = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(e);
            return e.defaultPrevented;
        };

        const { unmount } = render(<Form dirty />);
        expect(fire()).toBe(true);

        // 화면을 닫은 뒤에는 잡지 않는다 — 남아 있으면 엉뚱한 곳에서 새로고침이 막힌다.
        unmount();
        expect(fire()).toBe(false);
    });
});

describe('confirmLeaveUnsaved', () => {
    it('입력 중인 것이 없으면 묻지 않고 통과시킨다', async () => {
        const confirm = vi.spyOn(useConfirmStore.getState(), 'confirm');
        await expect(confirmLeaveUnsaved()).resolves.toBe(true);
        expect(confirm).not.toHaveBeenCalled();
        confirm.mockRestore();
    });

    it('입력 중이면 어느 화면인지 적어 묻는다', async () => {
        render(<Form dirty />);

        const promise = confirmLeaveUnsaved();
        // 경고창이 열렸고, 문구에 화면 이름이 들어간다.
        const { open, options } = useConfirmStore.getState();
        expect(open).toBe(true);
        expect(options.message).toContain('실적 일괄 등록');
        expect(options.cancelText).toBe('계속 입력');

        act(() => useConfirmStore.getState().handleConfirm());
        await expect(promise).resolves.toBe(true);
    });

    it('"계속 입력"을 고르면 이동을 막는다', async () => {
        render(<Form dirty />);

        const promise = confirmLeaveUnsaved();
        act(() => useConfirmStore.getState().handleCancel());

        await expect(promise).resolves.toBe(false);
    });
});

describe('confirmDiscardInput', () => {
    it('창을 닫기 전에도 같은 경고를 낸다', async () => {
        const promise = confirmDiscardInput('실적 일괄 등록');

        const { open, options } = useConfirmStore.getState();
        expect(open).toBe(true);
        expect(options.message).toContain('실적 일괄 등록');
        expect(options.confirmText).toBe('닫기');

        act(() => useConfirmStore.getState().handleCancel());
        await expect(promise).resolves.toBe(false);
    });
});
