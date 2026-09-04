import { render, screen, act, fireEvent } from '@testing-library/react';
import { useRef, useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Modal from '../../components/common/Modal';

// 회귀 방지: 모달이 열릴 때 자동 포커스가 헤더 닫기(X) 버튼으로 가면
// 한글 IME 조합 중 포커스를 빼앗겨 이름 입력이 X 버튼으로 튄다.
describe('Modal 자동 포커스', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('열리면 헤더 닫기(X) 버튼이 아니라 첫 입력 필드로 포커스가 간다', () => {
    render(
      <Modal open title="신규 등록" onClose={() => {}}>
        <form>
          <input aria-label="이름" />
        </form>
      </Modal>,
    );
    // 50ms 자동 포커스 타이머 실행
    act(() => {
      vi.advanceTimersByTime(60);
    });

    const input = screen.getByLabelText('이름');
    const closeBtn = screen.getByRole('button', { name: '닫기' });
    expect(document.activeElement).toBe(input);
    expect(document.activeElement).not.toBe(closeBtn);
  });

  it('입력 필드가 없으면 버튼으로 폴백 포커스한다', () => {
    render(
      <Modal open title="알림" onClose={() => {}}>
        <p>본문</p>
        <button type="button">확인</button>
      </Modal>,
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(document.activeElement?.tagName).toBe('BUTTON');
  });

  // 회귀 방지: 모달 내부 입력으로 부모가 리렌더되면 onClose 콜백의 identity가 바뀐다.
  // 자동 포커스 effect가 그 identity에 의존하면 매 타자마다 effect가 재실행되면서
  // 포커스가 첫 입력(이름)으로 튄다.
  it('입력 중 부모가 리렌더돼도 포커스를 첫 입력 필드로 되돌리지 않는다', () => {
    function Harness() {
      const [birth, setBirth] = useState('');
      // 부모 리렌더마다 새로 만들어지는 콜백 (실제 모달들이 쓰는 패턴)
      return (
        <Modal open title="신규 등록" onClose={() => { /* noop */ }}>
          <form>
            <input aria-label="이름" />
            <input
              aria-label="생년월일"
              value={birth}
              onChange={(e) => setBirth(e.target.value)}
            />
          </form>
        </Modal>
      );
    }
    render(<Harness />);
    act(() => {
      vi.advanceTimersByTime(60);
    });

    const birthInput = screen.getByLabelText('생년월일') as HTMLInputElement;
    const nameInput = screen.getByLabelText('이름');
    birthInput.focus();
    fireEvent.change(birthInput, { target: { value: '1' } });

    // 리렌더 직후 + 자동 포커스 타이머가 돌아도 포커스는 그대로 생년월일에 있어야 한다
    expect(document.activeElement).toBe(birthInput);
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(document.activeElement).toBe(birthInput);
    expect(document.activeElement).not.toBe(nameInput);

    // 이어서 입력한 값이 생년월일에 그대로 쌓인다
    fireEvent.change(birthInput, { target: { value: '19' } });
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(birthInput.value).toBe('19');
    expect(document.activeElement).toBe(birthInput);
  });
});

// 아래 옵션들은 직접 만든 모달 5개를 이 프리미티브로 옮기면서 필요해진 것들이다.
// 하나하나 실제 소비자가 있다 — 쓰는 곳 없이 미리 만들어 둔 것은 없다.
describe('Modal 이관 옵션', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const panel = () => screen.getByRole('dialog');

  it('initialFocusRef를 주면 휴리스틱 대신 그 요소로 포커스한다', () => {
    // ConfirmModal은 type="confirm"일 때 "확인" 버튼에 포커스를 준다. DOM 순서로는
    // "취소"가 먼저라 기본 휴리스틱(첫 버튼)으로는 Enter 한 번에 확인이 안 된다.
    function Harness() {
      const confirmRef = useRef<HTMLButtonElement>(null);
      return (
        <Modal open onClose={() => {}} initialFocusRef={confirmRef}>
          <button type="button">취소</button>
          <button type="button" ref={confirmRef}>확인</button>
        </Modal>
      );
    }
    render(<Harness />);
    act(() => { vi.advanceTimersByTime(60); });

    expect(document.activeElement).toBe(screen.getByRole('button', { name: '확인' }));
  });

  it('variant="bare"는 기본 패널 스타일을 붙이지 않는다', () => {
    // ConfirmModal은 glass-card 룩을 쓴다. 기본 bg-white가 함께 붙으면 유틸리티가
    // 이겨서 유리 질감이 사라진다.
    render(
      <Modal open onClose={() => {}} variant="bare" className="glass-card p-6">
        <p>본문</p>
      </Modal>,
    );
    expect(panel().className).not.toContain('bg-white');
    expect(panel().className).toContain('glass-card');
  });

  it('sheetOnMobile은 모바일에서 하단 시트로 붙인다', () => {
    // AskAIModal은 모바일에서 화면 아래에 붙는 시트다. 가운데 카드로 바뀌면 UI 변경이다.
    render(
      <Modal open onClose={() => {}} sheetOnMobile>
        <p>본문</p>
      </Modal>,
    );
    const backdrop = panel().parentElement!;
    expect(backdrop.className).toContain('items-end');
    expect(backdrop.className).toContain('sm:items-center');
  });

  it('넓은 표 모달을 위한 size를 지원한다', () => {
    render(<Modal open onClose={() => {}} size="7xl"><p>본문</p></Modal>);
    expect(panel().className).toContain('max-w-7xl');
  });
});
