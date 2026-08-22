/**
 * ToastProviderWrapper — 토스트 알림의 접근성(live region) 검증.
 *
 * 스크린 리더는 live region이 "미리 존재하는" 상태에서 내용이 삽입될 때만 읽어 준다.
 * 알림이 뜰 때 컨테이너째 나타나면 아무에게도 전달되지 않는다. 과거 구현은
 * {toasts.length > 0 && <div>...}로 컨테이너를 조건부 렌더했고 aria-live도 없었다.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ToastProviderWrapper } from '../../hooks/ToastProvider';
import { useToastStore } from '../../store/useToastStore';

beforeEach(() => {
  useToastStore.setState({ toasts: [] });
});

describe('ToastProviderWrapper — live region', () => {
  it('토스트가 없어도 live region 컨테이너가 존재한다', () => {
    render(<ToastProviderWrapper><div>본문</div></ToastProviderWrapper>);

    const region = screen.getByRole('status');
    expect(region).toBeInTheDocument();
    expect(region).toHaveAttribute('aria-live', 'polite');
  });

  it('자식 콘텐츠를 그대로 렌더한다', () => {
    render(<ToastProviderWrapper><div>본문</div></ToastProviderWrapper>);
    expect(screen.getByText('본문')).toBeInTheDocument();
  });

  it('토스트를 추가하면 기존 live region 안에 삽입된다 (컨테이너가 새로 생기지 않는다)', () => {
    render(<ToastProviderWrapper><div>본문</div></ToastProviderWrapper>);
    const regionBefore = screen.getByRole('status');

    act(() => {
      useToastStore.setState({
        toasts: [{ id: 1, message: '저장했습니다', type: 'success', actionLabel: null, onAction: null }],
      });
    });

    const regionAfter = screen.getByRole('status');
    // 같은 DOM 노드여야 한다 — 컨테이너가 교체되면 스크린 리더가 읽지 못한다
    expect(regionAfter).toBe(regionBefore);
    expect(regionAfter).toHaveTextContent('저장했습니다');
  });

  it('여러 토스트가 한 live region 안에 모인다', () => {
    render(<ToastProviderWrapper><div>본문</div></ToastProviderWrapper>);

    act(() => {
      useToastStore.setState({
        toasts: [
          { id: 1, message: '첫 번째', type: 'info', actionLabel: null, onAction: null },
          { id: 2, message: '두 번째', type: 'error', actionLabel: null, onAction: null },
        ],
      });
    });

    expect(screen.getAllByRole('status')).toHaveLength(1);
    const region = screen.getByRole('status');
    expect(region).toHaveTextContent('첫 번째');
    expect(region).toHaveTextContent('두 번째');
  });

  it('토스트 항목은 클릭을 받을 수 있다 (컨테이너의 pointer-events-none을 덮는다)', () => {
    render(<ToastProviderWrapper><div>본문</div></ToastProviderWrapper>);

    act(() => {
      useToastStore.setState({
        toasts: [{ id: 1, message: '닫으려면 클릭', type: 'info', actionLabel: null, onAction: null }],
      });
    });

    const item = screen.getByText('닫으려면 클릭').closest('div');
    expect(item?.className).toContain('pointer-events-auto');
  });
});
