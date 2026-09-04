import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ConfirmModal from '../../components/common/ConfirmModal';
import { useConfirmStore } from '../../store/useConfirmStore';

const TestConfirmModal = () => {
    const { open, options, handleConfirm, handleCancel } = useConfirmStore();
    return (
        <ConfirmModal
            open={open}
            title={options.title}
            message={options.message}
            type={options.type}
            inputPlaceholder={options.inputPlaceholder}
            confirmText={options.confirmText || '확인'}
            cancelText={options.cancelText || '취소'}
            confirmColor={options.confirmColor || 'primary'}
            onConfirm={handleConfirm}
            onCancel={handleCancel}
        />
    );
};

describe('ConfirmModal Component', () => {
    beforeEach(() => {
        // Zustand 스토어 초기화
        useConfirmStore.setState({
            open: true,
            options: {
                type: 'confirm',
                title: '확인 모달',
                message: '진행하시겠습니까?',
                confirmColor: 'primary',
                inputPlaceholder: '',
                confirmText: '확인',
                cancelText: '취소',
            },
            resolveCallback: vi.fn(),
        });
    });

    it('store 상태에 따라 모달 제목과 내용이 올바르게 렌더링된다', () => {
        render(<TestConfirmModal />);
        expect(screen.getByText('확인 모달')).toBeInTheDocument();
        expect(screen.getByText('진행하시겠습니까?')).toBeInTheDocument();
    });

    it('다크 모드에서도 사용하기 적합한 dialog 역할을 가진다', () => {
        render(<TestConfirmModal />);
        const dialog = screen.getByRole('dialog');
        expect(dialog).toBeInTheDocument();
        // 테마를 전환하는 클래스들이 제대로 포함되어있는지 확인
        // 모달창 래퍼 자체가 .glass-card를 가진 요소이다.
        expect(dialog.classList.contains('glass-card')).toBe(true);
    });

    it('확인 버튼 클릭 시 resolve에 true를 전달하고 닫힌다', async () => {
        render(<TestConfirmModal />);
        const resolveFn = useConfirmStore.getState().resolveCallback;
        
        fireEvent.click(screen.getByText('확인'));
        expect(resolveFn).toHaveBeenCalledWith(true);
        expect(useConfirmStore.getState().open).toBe(false);
    });

    it('취소 버튼 클릭 시 resolve에 false를 전달하고 닫힌다', () => {
        render(<TestConfirmModal />);
        const resolveFn = useConfirmStore.getState().resolveCallback;
        
        fireEvent.click(screen.getByText('취소'));
        expect(resolveFn).toHaveBeenCalledWith(false);
        expect(useConfirmStore.getState().open).toBe(false);
    });

    it('타입이 input일 때 입력박스가 렌더링되고 입력값을 resolve로 전달한다', () => {
        useConfirmStore.setState({
            ...useConfirmStore.getState(),
            options: {
                ...useConfirmStore.getState().options,
                type: 'input',
                inputPlaceholder: '반려 사유 입력'
            },
            resolveCallback: useConfirmStore.getState().resolveCallback || vi.fn()
        });
        render(<TestConfirmModal />);
        
        const input = screen.getByPlaceholderText('반려 사유 입력');
        expect(input).toBeInTheDocument();

        fireEvent.change(input, { target: { value: '일정 중복' } });
        const resolveFn = useConfirmStore.getState().resolveCallback;
        fireEvent.click(screen.getByText('확인'));

        expect(resolveFn).toHaveBeenCalledWith('일정 중복');
    });

    // ── 껍데기를 Modal로 옮기며 고정한 계약 ────────────────────────
    // Escape와 초기 포커스는 구현은 있었지만 검증하는 테스트가 없었다.
    // 껍데기를 갈아 끼우는 변경이라 여기서 명시적으로 잡아 둔다.
    describe('공용 프리미티브 위임', () => {
        it('Escape로 닫힌다', () => {
            render(<TestConfirmModal />);
            const resolveFn = useConfirmStore.getState().resolveCallback;

            fireEvent.keyDown(window, { key: 'Escape' });

            expect(resolveFn).toHaveBeenCalledWith(false);
            expect(useConfirmStore.getState().open).toBe(false);
        });

        it('확인 타입은 취소가 아니라 확인 버튼에 포커스한다', () => {
            vi.useFakeTimers();
            try {
                render(<TestConfirmModal />);
                act(() => { vi.advanceTimersByTime(60); });
                expect(document.activeElement).toBe(screen.getByText('확인'));
            } finally {
                vi.useRealTimers();
            }
        });

        it('입력 타입은 입력창에 포커스한다', () => {
            useConfirmStore.setState({
                ...useConfirmStore.getState(),
                options: { ...useConfirmStore.getState().options, type: 'input', inputPlaceholder: '사유' },
            });
            vi.useFakeTimers();
            try {
                render(<TestConfirmModal />);
                act(() => { vi.advanceTimersByTime(60); });
                expect(document.activeElement).toBe(screen.getByPlaceholderText('사유'));
            } finally {
                vi.useRealTimers();
            }
        });
    });

    // ── 포커스 트랩 ────────────────────────────────────────────────
    // 구현(handleTrapFocus)은 있었지만 검증하는 테스트가 없었다. E2E에는
    // "expect(count).toBeGreaterThanOrEqual(0)" 처럼 항상 통과하는 단정만 있어
    // 이 항목이 검증됐다고 착각하게 만들었다. 여기서 실제로 확인한다.
    describe('포커스 트랩', () => {
        it('마지막 요소에서 Tab을 누르면 첫 요소로 순환한다', () => {
            render(<TestConfirmModal />);
            const dialog = screen.getByRole('dialog');
            const focusable = dialog.querySelectorAll<HTMLElement>(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            expect(focusable.length).toBeGreaterThan(1);

            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            last.focus();
            expect(document.activeElement).toBe(last);

            fireEvent.keyDown(window, { key: 'Tab' });
            expect(document.activeElement).toBe(first);
        });

        it('첫 요소에서 Shift+Tab을 누르면 마지막 요소로 순환한다', () => {
            render(<TestConfirmModal />);
            const dialog = screen.getByRole('dialog');
            const focusable = dialog.querySelectorAll<HTMLElement>(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            const first = focusable[0];
            const last = focusable[focusable.length - 1];

            first.focus();
            fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
            fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
            expect(document.activeElement).toBe(last);
        });

        it('중간 요소에서는 Tab을 가로채지 않는다 (브라우저 기본 이동 유지)', () => {
            render(<TestConfirmModal />);
            const dialog = screen.getByRole('dialog');
            const focusable = dialog.querySelectorAll<HTMLElement>(
                'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
            );
            const first = focusable[0];
            first.focus();

            // 첫 요소는 "마지막"이 아니므로 preventDefault되지 않아야 한다
            const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
            window.dispatchEvent(ev);
            expect(ev.defaultPrevented).toBe(false);
        });

        it('모달이 닫히면 Tab 키를 가로채지 않는다', () => {
            useConfirmStore.setState({ open: false });
            render(<TestConfirmModal />);

            const ev = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
            window.dispatchEvent(ev);
            expect(ev.defaultPrevented).toBe(false);
        });
    });
});
