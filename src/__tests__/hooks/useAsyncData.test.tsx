/**
 * useAsyncData 계약 — 조회 훅 14개가 각자 구현하던 뼈대를 하나로 모은 훅.
 *
 * 이 파일이 지키는 것은 훅이 **보장한다고 적은 세 가지**다. 조사(2026-09-12) 결과
 * 기존 훅들은 셋 중 하나도 온전히 갖추지 못했다 — 언마운트 가드는 14개 중 6개,
 * 경쟁 응답 처리와 AbortController 는 0개였다.
 */
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useCallback } from 'react';
import { useAsyncData } from '../../hooks/useAsyncData';

/** resolve 시점을 테스트가 직접 잡는 프라미스. */
function deferred<T>() {
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

describe('useAsyncData — 기본 동작', () => {
    it('성공하면 data를 채우고 loading을 내린다', async () => {
        const fetcher = vi.fn().mockResolvedValue(['a', 'b']);
        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));

        expect(result.current.loading).toBe(true);
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(result.current.data).toEqual(['a', 'b']);
        expect(result.current.error).toBe(false);
    });

    it('실패하면 error를 올리고 onError로 알린다', async () => {
        const boom = new Error('실패');
        const onError = vi.fn();
        const fetcher = vi.fn().mockRejectedValue(boom);

        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onError }),
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.error).toBe(true);
        expect(onError).toHaveBeenCalledWith(boom);
    });

    it('skip이면 요청하지 않고 loading을 바로 내린다', async () => {
        const fetcher = vi.fn();
        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { skip: true }),
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(fetcher).not.toHaveBeenCalled();
    });
});

// ── 보장 1 ─────────────────────────────────────────────────────────
describe('보장 1 — 언마운트 뒤에는 setState 하지 않는다', () => {
    it('언마운트된 뒤 도착한 성공 응답을 버린다', async () => {
        const d = deferred<string[]>();
        const fetcher = vi.fn().mockReturnValue(d.promise);
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

        const { result, unmount } = renderHook(() =>
            useAsyncData(useCallback(fetcher, [])),
        );
        const before = result.current.data;

        unmount();
        await act(async () => {
            d.resolve(['늦게 도착']);
            await d.promise;
        });

        // 언마운트 뒤 상태 갱신이 일어났다면 React가 경고를 낸다.
        expect(errorSpy).not.toHaveBeenCalled();
        expect(result.current.data).toBe(before);
        errorSpy.mockRestore();
    });

    it('언마운트된 뒤 도착한 실패에는 onError를 부르지 않는다', async () => {
        const d = deferred<string[]>();
        const onError = vi.fn();
        const fetcher = vi.fn().mockReturnValue(d.promise);

        const { unmount } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onError }),
        );

        unmount();
        await act(async () => {
            d.reject(new Error('늦은 실패'));
            await d.promise.catch(() => {});
        });

        expect(onError).not.toHaveBeenCalled();
    });
});

// ── 보장 2 ─────────────────────────────────────────────────────────
describe('보장 2 — 경쟁 응답은 마지막 요청만 반영한다', () => {
    it('먼저 보낸 요청이 늦게 도착해도 화면을 덮어쓰지 않는다', async () => {
        const slow = deferred<string>();
        const fast = deferred<string>();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(slow.promise)
            .mockReturnValueOnce(fast.promise);

        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));

        // 1번 요청이 아직 떠 있는 상태에서 2번 요청을 띄운다.
        act(() => {
            void result.current.refresh();
        });
        expect(fetcher).toHaveBeenCalledTimes(2);

        // 나중 요청이 먼저 도착 → 반영된다.
        await act(async () => {
            fast.resolve('나중 요청');
            await fast.promise;
        });
        expect(result.current.data).toBe('나중 요청');

        // 먼저 보낸 요청이 뒤늦게 도착 → 버린다.
        await act(async () => {
            slow.resolve('먼저 보낸 요청');
            await slow.promise;
        });
        expect(result.current.data).toBe('나중 요청');
    });

    it('뒤처진 요청의 실패는 error를 올리지 않는다', async () => {
        const slow = deferred<string>();
        const fast = deferred<string>();
        const onError = vi.fn();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(slow.promise)
            .mockReturnValueOnce(fast.promise);

        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onError }),
        );

        act(() => {
            void result.current.refresh();
        });
        await act(async () => {
            fast.resolve('성공');
            await fast.promise;
        });

        await act(async () => {
            slow.reject(new Error('뒤처진 실패'));
            await slow.promise.catch(() => {});
        });

        expect(result.current.error).toBe(false);
        expect(result.current.data).toBe('성공');
        expect(onError).not.toHaveBeenCalled();
    });
});

// ── 보장 3 ─────────────────────────────────────────────────────────
describe('보장 3 — refresh()는 옛 값을 되살리지 않는다', () => {
    it('refresh()는 fetcher를 다시 호출해 그 결과로 교체한다', async () => {
        const fetcher = vi
            .fn()
            .mockResolvedValueOnce('처음')
            .mockResolvedValueOnce('갱신됨');

        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));
        await waitFor(() => expect(result.current.data).toBe('처음'));

        await act(async () => {
            await result.current.refresh();
        });

        expect(fetcher).toHaveBeenCalledTimes(2);
        expect(result.current.data).toBe('갱신됨');
    });

    it('훅이 결과를 따로 캐시하지 않는다 — 매 호출이 fetcher를 탄다', async () => {
        // 이 훅이 자체 캐시를 두면 invalidateApiPath() 뒤에도 옛 값을 돌려줄 수 있다.
        // apiFetch 한 곳만 캐시를 갖는다는 경계를 여기서 고정한다.
        const fetcher = vi.fn().mockResolvedValue('값');
        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => { await result.current.refresh(); });
        await act(async () => { await result.current.refresh(); });

        expect(fetcher).toHaveBeenCalledTimes(3);
    });
});

// ── onSuccess — 조회 결과에서 다른 상태를 만드는 훅을 위한 것 ──────
describe('onSuccess — 응답이 도착했을 때', () => {
    it('결과를 인자로 받아 호출된다', async () => {
        const onSuccess = vi.fn();
        const fetcher = vi.fn().mockResolvedValue(['a']);

        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onSuccess }),
        );
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalledWith(['a']);
    });

    it('실패에는 호출되지 않는다', async () => {
        const onSuccess = vi.fn();
        const fetcher = vi.fn().mockRejectedValue(new Error('실패'));

        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onSuccess, onError: () => {} }),
        );
        await waitFor(() => expect(result.current.loading).toBe(false));

        expect(onSuccess).not.toHaveBeenCalled();
    });

    it('언마운트된 뒤 도착한 성공에는 호출되지 않는다', async () => {
        const d = deferred<string[]>();
        const onSuccess = vi.fn();
        const fetcher = vi.fn().mockReturnValue(d.promise);

        const { unmount } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onSuccess }),
        );

        unmount();
        await act(async () => {
            d.resolve(['늦게 도착']);
            await d.promise;
        });

        expect(onSuccess).not.toHaveBeenCalled();
    });

    it('뒤처진 요청의 성공에는 호출되지 않는다', async () => {
        // 여기가 핵심이다. onSuccess로 다른 상태(예: 출석 체크맵)를 만드는 훅에서
        // 뒤처진 응답이 콜백을 타면, data는 최신인데 파생 상태만 옛 응답이 된다.
        const slow = deferred<string>();
        const fast = deferred<string>();
        const onSuccess = vi.fn();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(slow.promise)
            .mockReturnValueOnce(fast.promise);

        const { result } = renderHook(() =>
            useAsyncData(useCallback(fetcher, []), { onSuccess }),
        );

        act(() => {
            void result.current.refresh();
        });

        await act(async () => {
            fast.resolve('나중 요청');
            await fast.promise;
        });
        await act(async () => {
            slow.resolve('먼저 보낸 요청');
            await slow.promise;
        });

        expect(onSuccess).toHaveBeenCalledTimes(1);
        expect(onSuccess).toHaveBeenCalledWith('나중 요청');
    });
});

// ── refresh({ silent }) — 배경 갱신 ────────────────────────────────
describe('refresh({ silent }) — 화면을 깜빡이지 않는 갱신', () => {
    it('기본 갱신은 loading을 올린다', async () => {
        const first = deferred<string>();
        const second = deferred<string>();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise);

        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));
        await act(async () => { first.resolve('처음'); await first.promise; });
        expect(result.current.loading).toBe(false);

        act(() => { void result.current.refresh(); });
        expect(result.current.loading).toBe(true);

        await act(async () => { second.resolve('갱신'); await second.promise; });
        expect(result.current.loading).toBe(false);
    });

    it('silent 갱신은 loading을 올리지 않는다', async () => {
        // 쓰기가 성공한 뒤 목록을 다시 받는 경우다. loading을 올리면 방금 고친 화면이
        // 스켈레톤으로 한 번 깜빡인다 — 사용자가 보기에 저장이 실패한 것처럼 보인다.
        const first = deferred<string>();
        const second = deferred<string>();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise);

        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));
        await act(async () => { first.resolve('처음'); await first.promise; });

        act(() => { void result.current.refresh({ silent: true }); });
        expect(result.current.loading).toBe(false);

        await act(async () => { second.resolve('갱신'); await second.promise; });
        expect(result.current.data).toBe('갱신');
        expect(result.current.loading).toBe(false);
    });

    it('silent 갱신도 경쟁 응답 처리를 그대로 받는다', async () => {
        const first = deferred<string>();
        const slow = deferred<string>();
        const fast = deferred<string>();
        const fetcher = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(slow.promise)
            .mockReturnValueOnce(fast.promise);

        const { result } = renderHook(() => useAsyncData(useCallback(fetcher, [])));
        await act(async () => { first.resolve('처음'); await first.promise; });

        act(() => { void result.current.refresh({ silent: true }); });
        act(() => { void result.current.refresh({ silent: true }); });

        await act(async () => { fast.resolve('나중'); await fast.promise; });
        await act(async () => { slow.resolve('먼저'); await slow.promise; });

        expect(result.current.data).toBe('나중');
    });
});

// ── setData — 낙관적 갱신 전용 탈출구 ──────────────────────────────
describe('setData — 쓰기 성공 뒤 낙관적 갱신', () => {
    it('가져온 값을 그 자리에서 바꾼다 (요청을 더 보내지 않는다)', async () => {
        const fetcher = vi.fn().mockResolvedValue(['a', 'b', 'c']);
        const { result } = renderHook(() => useAsyncData<string[]>(useCallback(fetcher, [])));
        await waitFor(() => expect(result.current.data).toEqual(['a', 'b', 'c']));

        act(() => {
            result.current.setData((prev) => (prev ?? []).filter((x) => x !== 'b'));
        });

        expect(result.current.data).toEqual(['a', 'c']);
        expect(fetcher).toHaveBeenCalledTimes(1); // refresh 로 바꾸면 2가 된다
    });

    it('다음 refresh()가 서버 값으로 덮어쓴다', async () => {
        const fetcher = vi.fn().mockResolvedValue(['서버값']);
        const { result } = renderHook(() => useAsyncData<string[]>(useCallback(fetcher, [])));
        await waitFor(() => expect(result.current.data).toEqual(['서버값']));

        act(() => { result.current.setData(['로컬로 바꾼 값']); });
        expect(result.current.data).toEqual(['로컬로 바꾼 값']);

        await act(async () => { await result.current.refresh(); });
        expect(result.current.data).toEqual(['서버값']);
    });
});
