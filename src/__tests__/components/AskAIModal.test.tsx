import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AskAIModal from '../../components/common/AskAIModal';

vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(),
  httpsCallable: vi.fn(() => vi.fn()),
}));

// jsdom에 없는 API — 채팅 영역이 새 메시지로 스크롤할 때 쓴다.
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

function renderModal() {
  const onClose = vi.fn();
  render(
    <MemoryRouter>
      <AskAIModal isOpen onClose={onClose} />
    </MemoryRouter>,
  );
  return { onClose };
}

// 키보드만 쓰는 사용자가 가장 갇히기 쉬운 화면이다 — 채팅 패널이라 내부 요소가
// 계속 늘어나는데 포커스 트랩도 Escape도 없었다. common/Modal로 옮기며 고정한다.
describe('AskAIModal 접근성', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('Escape로 닫힌다', () => {
    const { onClose } = renderModal();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('열리면 질문 입력창으로 포커스가 간다', () => {
    renderModal();
    act(() => { vi.advanceTimersByTime(60); });

    expect(document.activeElement).toBe(screen.getByPlaceholderText('질문을 입력하세요...'));
  });

  it('dialog 역할과 제목 연결을 갖는다', () => {
    renderModal();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAccessibleName(/AI에게 물어보기/);
  });

  it('모바일에서는 하단 시트로 뜬다', () => {
    // 데스크톱 가운데 카드로 바뀌면 UI 변경이라, 이관하면서 그대로 유지한다.
    renderModal();
    const backdrop = screen.getByRole('dialog').parentElement!;
    expect(backdrop.className).toContain('items-end');
    expect(backdrop.className).toContain('sm:items-center');
  });
});
