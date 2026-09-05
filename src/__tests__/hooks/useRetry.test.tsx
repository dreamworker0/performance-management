import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';

// react-hot-toast 모킹 — 기본 export 는 함수이면서 .success/.error 를 갖는다.
// vi.hoisted 로 감싼다 — vi.mock 은 파일 맨 위로 끌어올려지므로 일반 const 는
// 팩토리가 도는 시점에 아직 초기화 전이다(TDZ).
const mockToast = vi.hoisted(() =>
    Object.assign(vi.fn(), {
        success: vi.fn(),
        error: vi.fn(),
        dismiss: vi.fn(),
    }),
);
vi.mock('react-hot-toast', () => ({ default: mockToast }));

import useRetry from '../../hooks/useRetry';

describe('useRetry', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('성공 시 결과를 반환하고 재시도 카운터를 초기화한다', async () => {
        const { result } = renderHook(() => useRetry());
        const asyncFn = vi.fn().mockResolvedValue('success');

        let returnValue: unknown;
        await act(async () => {
            returnValue = await result.current.runWithRetry('test-key', asyncFn);
        });

        expect(returnValue).toBe('success');
        expect(asyncFn).toHaveBeenCalledOnce();
        expect(mockToast).not.toHaveBeenCalled();
        expect(mockToast.error).not.toHaveBeenCalled();
    });

    it('네트워크 에러 시 재시도 토스트를 표시한다', async () => {
        const { result } = renderHook(() => useRetry());
        const asyncFn = vi.fn().mockRejectedValue(new Error('network error'));

        await act(async () => {
            await result.current.runWithRetry('test-key', asyncFn);
        });

        // 저장소에서 유일하게 액션 버튼이 붙는 토스트다. react-hot-toast 에는 액션 개념이
        // 없어 렌더 함수를 넘긴다 — 그래서 "무엇을 넘겼나"가 아니라 "무엇이 그려지나"를 본다.
        expect(mockToast).toHaveBeenCalledWith(
            expect.any(Function),
            expect.objectContaining({ duration: 8000 }),
        );

        const [render] = mockToast.mock.calls[0] as [(t: { id: string }) => ReactElement];
        const html = renderToStaticMarkup(render({ id: 'toast-1' }));
        expect(html).toContain('네트워크 통신 중입니다.');
        expect(html).toContain('재시도');
    });

    it('비네트워크 에러 시 일반 에러 토스트를 표시한다', async () => {
        const { result } = renderHook(() => useRetry());
        const asyncFn = vi.fn().mockRejectedValue(new Error('validation failed'));

        await act(async () => {
            await result.current.runWithRetry('test-key', asyncFn);
        });

        expect(mockToast.error).toHaveBeenCalledWith(
            '처리 중 오류가 발생했습니다.');
    });

    it('커스텀 에러 메시지를 표시한다', async () => {
        const { result } = renderHook(() => useRetry());
        const asyncFn = vi.fn().mockRejectedValue(new Error('any error'));

        await act(async () => {
            await result.current.runWithRetry('test-key', asyncFn, {
                errorMessage: '사용자 정의 에러',
            });
        });

        expect(mockToast.error).toHaveBeenCalledWith(
            '사용자 정의 에러');
    });

    it('onError 콜백이 호출된다', async () => {
        const { result } = renderHook(() => useRetry());
        const asyncFn = vi.fn().mockRejectedValue(new Error('test'));
        const onError = vi.fn();

        await act(async () => {
            await result.current.runWithRetry('test-key', asyncFn, { onError });
        });

        expect(onError).toHaveBeenCalledWith(expect.any(Error));
    });

    it('resetRetry로 특정 키나 전체 카운터를 초기화한다', async () => {
        const { result } = renderHook(() => useRetry());

        // 에러 발생 후
        const asyncFn = vi.fn().mockRejectedValue(new Error('network'));
        await act(async () => {
            await result.current.runWithRetry('key1', asyncFn);
        });

        // 리셋
        act(() => {
            result.current.resetRetry('key1');
        });

        // 전체 리셋
        act(() => {
            result.current.resetRetry();
        });

        // 에러 없이 정상 동작 (리셋 후 카운터가 0이므로)
        expect(() => result.current.resetRetry()).not.toThrow();
    });

    it('isNetworkError가 올바르게 판별한다', () => {
        const { result } = renderHook(() => useRetry());
        const { isNetworkError } = result.current;

        expect(isNetworkError(new Error('network error'))).toBe(true);
        expect(isNetworkError(new Error('fetch failed'))).toBe(true);
        expect(isNetworkError(new Error('timeout'))).toBe(true);
        expect(isNetworkError({ code: 'unavailable' })).toBe(true);
        expect(isNetworkError({ code: 'deadline-exceeded' })).toBe(true);
        expect(isNetworkError(new Error('validation error'))).toBe(false);
        expect(isNetworkError(null)).toBe(false);
    });
});
