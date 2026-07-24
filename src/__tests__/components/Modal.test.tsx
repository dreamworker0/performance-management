import { render, screen, act } from '@testing-library/react';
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
});
