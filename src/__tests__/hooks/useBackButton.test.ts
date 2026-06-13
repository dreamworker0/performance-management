import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';

// react-router-dom 모킹
const mockUseLocation = vi.fn();
const mockUseNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useLocation: () => mockUseLocation(),
  useNavigate: () => mockUseNavigate,
}));

// useToast 모킹
const mockShowToast = vi.fn();
vi.mock('../../hooks/useToast', () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

import useBackButton from '../../hooks/useBackButton';

describe('useBackButton', () => {
  let originalMatchMedia: typeof window.matchMedia;

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseLocation.mockReturnValue({ pathname: '/employee' });
    originalMatchMedia = window.matchMedia;
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('standalone 모드가 아니면 이벤트 리스너를 등록하지 않는다', () => {
    // standalone이 아닌 기본 브라우저 모드
    window.matchMedia = vi.fn().mockReturnValue({ matches: false });
    Object.defineProperty(navigator, 'standalone', { value: false, configurable: true });

    const addSpy = vi.spyOn(window, 'addEventListener');

    renderHook(() => useBackButton());

    // popstate 리스너가 등록되지 않아야 함
    const popstateCalls = addSpy.mock.calls.filter(
      (call) => (call[0] as string) === 'popstate'
    );
    expect(popstateCalls.length).toBe(0);

    addSpy.mockRestore();
  });

  it('standalone 모드에서 루트 경로이면 popstate 리스너를 등록한다', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });

    const addSpy = vi.spyOn(window, 'addEventListener');
    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    renderHook(() => useBackButton());

    const popstateCalls = addSpy.mock.calls.filter(
      (call) => (call[0] as string) === 'popstate'
    );
    expect(popstateCalls.length).toBe(1);

    // 루트 경로에서 더미 history 항목이 추가되어야 함
    expect(pushStateSpy).toHaveBeenCalledWith({ guard: true }, '');

    addSpy.mockRestore();
    pushStateSpy.mockRestore();
  });

  it('언마운트 시 이벤트 리스너를 정리한다', () => {
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });

    const removeSpy = vi.spyOn(window, 'removeEventListener');
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    const { unmount } = renderHook(() => useBackButton());
    unmount();

    const popstateCalls = removeSpy.mock.calls.filter(
      (call) => (call[0] as string) === 'popstate'
    );
    expect(popstateCalls.length).toBe(1);

    removeSpy.mockRestore();
  });

  it('ROOT_PATHS에 포함되지 않는 경로에서는 더미 항목을 추가하지 않는다', () => {
    mockUseLocation.mockReturnValue({ pathname: '/employee/records' });
    window.matchMedia = vi.fn().mockReturnValue({ matches: true });

    const pushStateSpy = vi.spyOn(window.history, 'pushState').mockImplementation(() => {});

    renderHook(() => useBackButton());

    expect(pushStateSpy).not.toHaveBeenCalled();

    pushStateSpy.mockRestore();
  });
});
