/**
 * useClientSearch — 네 곳에 흩어져 있던 이용자 자동완성 검색.
 *
 * IndividualForm(300ms)·RecordCreatePanel(250ms)·EnrollmentPanels(200ms)·
 * ClientStatsTab이 같은 디바운스 검색을 각자 구현했고 간격도 달랐다. 게다가 저장소
 * 전체에 AbortController가 0건이라 옛 응답이 최신 결과를 덮어쓸 수 있었다.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const getClients = vi.fn();
vi.mock('../../lib/api/clients', () => ({
    getClients: (...a: unknown[]) => getClients(...a),
}));

import { useClientSearch } from '../../hooks/useClientSearch';

const ROW = (id: string) => ({ id, clientNumber: id, name: id, status: 'active', closedAt: null, createdAt: '', profile: null });

beforeEach(() => {
    getClients.mockReset().mockResolvedValue({ clients: [], total: 0, page: 1, limit: 20 });
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('디바운스', () => {
    it('간격이 지나기 전에는 호출하지 않는다', () => {
        renderHook(() => useClientSearch('홍', { debounceMs: 250 }));

        act(() => { vi.advanceTimersByTime(240); });
        expect(getClients).not.toHaveBeenCalled();
    });

    it('간격이 지나면 한 번 호출한다', async () => {
        renderHook(() => useClientSearch('홍', { debounceMs: 250 }));

        await act(async () => { vi.advanceTimersByTime(260); });
        expect(getClients).toHaveBeenCalledTimes(1);
        // 페이지로 부른다 — 서버가 limit 만큼만 가져와 복호화한다(예전엔 최대 1만 건을 받아 잘랐다)
        expect(getClients.mock.calls[0][0]).toMatchObject({ search: '홍', status: 'active', page: 1, limit: 20 });
    });

    it('타이핑이 이어지면 마지막 것만 나간다', async () => {
        const { rerender } = renderHook(({ t }) => useClientSearch(t, { debounceMs: 250 }), {
            initialProps: { t: '홍' },
        });

        act(() => { vi.advanceTimersByTime(100); });
        rerender({ t: '홍길' });
        act(() => { vi.advanceTimersByTime(100); });
        rerender({ t: '홍길동' });
        await act(async () => { vi.advanceTimersByTime(260); });

        expect(getClients).toHaveBeenCalledTimes(1);
        expect(getClients.mock.calls[0][0]).toMatchObject({ search: '홍길동' });
    });
});

describe('빈 검색어', () => {
    it('공백뿐이면 호출하지 않고 결과를 비운다', async () => {
        const { result } = renderHook(() => useClientSearch('   '));

        await act(async () => { vi.advanceTimersByTime(500); });

        expect(getClients).not.toHaveBeenCalled();
        expect(result.current.results).toEqual([]);
        expect(result.current.searching).toBe(false);
    });
});

describe('취소', () => {
    it('요청에 signal을 실어 보낸다', async () => {
        renderHook(() => useClientSearch('홍', { debounceMs: 10 }));

        await act(async () => { vi.advanceTimersByTime(20); });

        const opts = getClients.mock.calls[0][1] as { signal?: AbortSignal };
        expect(opts?.signal).toBeInstanceOf(AbortSignal);
        expect(opts.signal!.aborted).toBe(false);
    });

    it('언마운트하면 진행 중 요청을 취소한다', async () => {
        const { unmount } = renderHook(() => useClientSearch('홍', { debounceMs: 10 }));
        await act(async () => { vi.advanceTimersByTime(20); });

        const signal = (getClients.mock.calls[0][1] as { signal: AbortSignal }).signal;
        expect(signal.aborted).toBe(false);

        unmount();
        expect(signal.aborted).toBe(true);
    });

    it('취소된 요청의 실패는 onError로 알리지 않는다', async () => {
        const onError = vi.fn();
        getClients.mockImplementation((_p: unknown, opts: { signal: AbortSignal }) =>
            new Promise((_res, rej) => {
                opts.signal.addEventListener('abort', () => rej(new DOMException('Aborted', 'AbortError')));
            }),
        );

        const { unmount } = renderHook(() => useClientSearch('홍', { debounceMs: 10, onError }));
        await act(async () => { vi.advanceTimersByTime(20); });
        unmount();
        await act(async () => { await Promise.resolve(); });

        expect(onError).not.toHaveBeenCalled();
    });
});

describe('결과', () => {
    it('limit만큼 서버에 요청하고 받은 결과를 준다', async () => {
        getClients.mockResolvedValue({ clients: Array.from({ length: 20 }, (_, i) => ROW(`c${i}`)), total: 50, page: 1, limit: 20 });

        const { result } = renderHook(() => useClientSearch('홍', { debounceMs: 10, limit: 20 }));
        // fake timer 환경에서 waitFor는 자체 타이머에 걸려 멈춘다 — 마이크로태스크만 흘린다.
        await act(async () => { vi.advanceTimersByTime(20); });
        await act(async () => { await Promise.resolve(); });

        expect(result.current.results).toHaveLength(20);
        expect(getClients.mock.calls[0][0]).toMatchObject({ page: 1, limit: 20 });
    });

    it('실패하면 결과를 비우고 onError로 알린다', async () => {
        const onError = vi.fn();
        getClients.mockRejectedValue(new Error('검색 실패'));

        const { result } = renderHook(() => useClientSearch('홍', { debounceMs: 10, onError }));
        await act(async () => { vi.advanceTimersByTime(20); });
        await act(async () => { await Promise.resolve(); });

        expect(onError).toHaveBeenCalledTimes(1);
        expect(result.current.results).toEqual([]);
    });
});
