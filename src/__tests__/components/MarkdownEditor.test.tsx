import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

const toastMock = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: toastMock }));

import MarkdownEditor from '@/components/common/MarkdownEditor';

/** 서식 단추 줄 + 쓰기/미리보기 탭 — 운영자 답변 칸 */
function Harness({ initial = '', maxLength, focusOnMount }: { initial?: string; maxLength?: number; focusOnMount?: boolean }) {
    const [value, setValue] = useState(initial);
    return (
        <>
            <label htmlFor="ed">답변</label>
            <MarkdownEditor id="ed" value={value} onChange={setValue} describedBy="ed-help" maxLength={maxLength} focusOnMount={focusOnMount} />
            <p id="ed-help">도움말</p>
        </>
    );
}

const textarea = () => screen.getByLabelText('답변') as HTMLTextAreaElement;

beforeEach(() => toastMock.mockReset());

describe('MarkdownEditor', () => {
    it('단추 줄은 "서식" 툴바이고, 단추마다 이름과 단축키 안내가 있다', () => {
        render(<Harness />);
        const toolbar = screen.getByRole('toolbar', { name: '서식' });
        const names = Array.from(toolbar.querySelectorAll('button')).map(b => b.getAttribute('aria-label'));
        expect(names).toEqual(['굵게 (Ctrl+B)', '기울임 (Ctrl+I)', '제목', '목록', '번호 목록', '인용', '코드', '링크 (Ctrl+K)']);
        expect(screen.getByRole('button', { name: /굵게/ })).toHaveAttribute('title', '굵게 (Ctrl+B)');
        expect(textarea()).toHaveAttribute('aria-describedby', 'ed-help');
        expect(screen.getByRole('button', { name: '쓰기' })).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('단추를 눌러도(mousedown) 입력 칸의 선택이 풀리지 않게 기본 동작을 막는다', () => {
        render(<Harness />);
        const btn = screen.getByRole('button', { name: /굵게/ });
        const prevented = !fireEvent.mouseDown(btn);
        expect(prevented).toBe(true);
    });

    it('글자를 고르고 [굵게]를 누르면 감싸고, 그 글자를 계속 선택해 둔다', () => {
        render(<Harness initial="반영했습니다" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        expect(el.value).toBe('**반영**했습니다');
        expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('반영');
    });

    it('[목록]은 커서가 있는 줄 앞에 기호를 붙인다', () => {
        render(<Harness initial="첫째" />);
        textarea().setSelectionRange(0, 0);
        fireEvent.click(screen.getByRole('button', { name: '목록' }));
        expect(textarea().value).toBe('- 첫째');
    });

    it('빈 칸에서 [목록]을 누르면 기호가 붙고 커서가 그 뒤에 온다', () => {
        render(<Harness />);
        const el = textarea();
        el.setSelectionRange(0, 0);
        fireEvent.click(screen.getByRole('button', { name: '목록' }));
        expect(el.value).toBe('- ');
        expect([el.selectionStart, el.selectionEnd]).toEqual([2, 2]);
    });

    it('단추가 글을 바꾸지 않았을 때 남은 선택 범위가 다음 입력에서 커서를 끌어가지 않는다', () => {
        // 빈 줄만 고른 채 [목록] — 붙일 줄이 없어 글이 그대로다
        render(<Harness initial={'가\n\n\n나'} />);
        const el = textarea();
        el.setSelectionRange(2, 4);
        fireEvent.click(screen.getByRole('button', { name: '목록' }));
        expect(el.value).toBe('가\n\n\n나');

        // 이어서 글을 치면 커서는 친 자리(끝)에 있어야 한다 — 옛 선택으로 튀면 안 된다
        fireEvent.change(el, { target: { value: '가\n\n\n나다' } });
        expect(el.value).toBe('가\n\n\n나다');
        expect([el.selectionStart, el.selectionEnd]).toEqual([6, 6]);
    });

    it('[링크]는 주소 자리를 선택해 둔다', () => {
        render(<Harness initial="안내" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.click(screen.getByRole('button', { name: /링크/ }));
        expect(el.value).toBe('[안내](https://)');
        expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('https://');
    });

    it('Ctrl+B·Ctrl+I·Ctrl+K 단축키', () => {
        render(<Harness initial="가나" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
        expect(el.value).toBe('**가나**');

        el.setSelectionRange(2, 4);
        fireEvent.keyDown(el, { key: 'b', ctrlKey: true });
        expect(el.value).toBe('가나');

        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'i', metaKey: true });
        expect(el.value).toBe('*가나*');

        el.setSelectionRange(0, 0);
        fireEvent.keyDown(el, { key: 'K', ctrlKey: true });
        expect(el.value).toBe('[링크 글자](https://)*가나*');
    });

    it('Ctrl+Shift+B 같은 다른 조합은 건드리지 않는다', () => {
        render(<Harness initial="가나" />);
        const el = textarea();
        el.setSelectionRange(0, 2);
        fireEvent.keyDown(el, { key: 'b', ctrlKey: true, shiftKey: true });
        fireEvent.keyDown(el, { key: 'b' });
        expect(el.value).toBe('가나');
    });

    it('[미리보기]에서는 서식대로 보이고 단추 줄이 숨는다, [쓰기]로 돌아오면 글이 그대로다', () => {
        render(<Harness initial={'**중요**\n- 하나'} />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('중요').tagName).toBe('STRONG');
        expect(screen.queryByRole('toolbar')).toBeNull();
        expect(screen.queryByLabelText('답변')).toBeNull();
        expect(screen.getByRole('button', { name: '미리보기' })).toHaveAttribute('aria-pressed', 'true');

        fireEvent.click(screen.getByRole('button', { name: '쓰기' }));
        expect(textarea().value).toBe('**중요**\n- 하나');
    });

    it('빈 글을 미리 보면 안내가 뜬다', () => {
        render(<Harness />);
        fireEvent.click(screen.getByRole('button', { name: '미리보기' }));
        expect(screen.getByText('미리 볼 내용이 없어요.')).toBeInTheDocument();
    });

    it('글자 수 제한을 넘게 되는 서식은 넣지 않고 알린다', () => {
        render(<Harness initial="가나다" maxLength={5} />);
        const el = textarea();
        el.setSelectionRange(0, 3);
        fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
        expect(el.value).toBe('가나다');
        expect(toastMock).toHaveBeenCalledTimes(1);

        // 제한 안이면 그대로 적용된다
        el.setSelectionRange(0, 3);
        fireEvent.click(screen.getByRole('button', { name: /기울임/ }));
        expect(el.value).toBe('*가나다*');
    });

    describe('되돌리기(Ctrl+Z) 기록', () => {
        // jsdom에는 편집 명령이 없다 — 브라우저처럼 선택 범위를 갈아 끼우고 input 이벤트를 내는 가짜를 둔다
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
        let exec: ReturnType<typeof vi.fn>;
        beforeEach(() => {
            exec = vi.fn((cmd: string, _ui?: boolean, arg?: string) => {
                const el = document.activeElement as HTMLTextAreaElement;
                const insert = cmd === 'insertText' ? arg ?? '' : '';
                const at = el.selectionStart;
                valueSetter.call(el, el.value.slice(0, at) + insert + el.value.slice(el.selectionEnd));
                el.setSelectionRange(at + insert.length, at + insert.length);
                el.dispatchEvent(new Event('input', { bubbles: true }));
                return true;
            });
            Object.defineProperty(document, 'execCommand', { value: exec, configurable: true, writable: true });
        });
        afterEach(() => {
            delete (document as { execCommand?: unknown }).execCommand;
        });

        // 값을 통째로 바꾸면(React 상태) 브라우저 되돌리기 기록에 남지 않아, 서식을 잘못 넣고 Ctrl+Z를
        // 누르면 그 전 타이핑까지 사라진다. 편집 명령으로 바뀐 부분만 갈아 끼워야 기록에 남는다.
        it('서식 단추는 바뀐 부분만 편집 명령으로 갈아 끼운다', () => {
            render(<Harness initial="반영했습니다" />);
            const el = textarea();
            el.setSelectionRange(0, 2);
            fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
            expect(exec).toHaveBeenCalledWith('insertText', false, '**반영**');
            expect(el.value).toBe('**반영**했습니다');
            expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('반영');
        });

        it('기호를 벗기는 것도 편집 명령으로 한다', () => {
            render(<Harness initial="**반영**했" />);
            const el = textarea();
            el.setSelectionRange(2, 4);
            fireEvent.click(screen.getByRole('button', { name: /굵게/ }));
            expect(exec).toHaveBeenCalled();
            expect(el.value).toBe('반영했');
            expect(el.value.slice(el.selectionStart, el.selectionEnd)).toBe('반영');
        });

        it('편집 명령이 실패하면 예전처럼 값을 바로 바꾼다', () => {
            exec.mockImplementation(() => false);
            render(<Harness initial="가나" />);
            const el = textarea();
            el.setSelectionRange(0, 2);
            fireEvent.click(screen.getByRole('button', { name: /기울임/ }));
            expect(el.value).toBe('*가나*');
        });
    });

    it('focusOnMount면 처음 그릴 때 입력 칸에 포커스한다(기본은 하지 않는다)', () => {
        const { unmount } = render(<Harness />);
        expect(document.activeElement).not.toBe(textarea());
        unmount();
        render(<Harness focusOnMount />);
        expect(document.activeElement).toBe(textarea());
    });
});
