/**
 * useStatsTab — 통계 탭 3종이 똑같이 되풀이하던 것.
 *
 * AgeStatsTab·CategoryStatsTab·ClientStatsTab이 (a) rows·loading·exporting 상태,
 * (b) cancelled 가드를 단 조회 useEffect, (c) 엑셀 내보내기 try/catch/finally를
 * 변수명만 바꿔 각자 들고 있었다(2026-09-03 전수 감사, 프론트 중복 5.0/10).
 *
 * 여기서 고정하는 것은 그 공통 계약이다 — 세 탭의 렌더를 각각 RTL로 찍는 대신
 * 추출 대상 자체를 직접 검증한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('react-hot-toast', () => ({
    default: { error: (...a: unknown[]) => toastError(...a), success: (...a: unknown[]) => toastSuccess(...a) },
}));

import { useStatsTab } from '../../components/admin/statistics/shared/useStatsTab';

const RANGE = { from: '2026-01-01', to: '2026-12-31' };

beforeEach(() => {
    toastError.mockClear();
    toastSuccess.mockClear();
});

describe('조회', () => {
    it('마운트하면 조회해서 rows를 채운다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [{ id: 'a' }] });

        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(result.current.rows).toEqual([{ id: 'a' }]);
        expect(fetcher).toHaveBeenCalledWith({ from: RANGE.from, to: RANGE.to, categoryIds: undefined });
    });

    it('selectionKey가 바뀌면 다시 조회한다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [] });
        const { rerender, result } = renderHook(
            ({ key }) => useStatsTab({ ...RANGE, categoryIds: ['c1'], selectionKey: key, fetcher, errorMessage: '실패' }),
            { initialProps: { key: 'a' } },
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(fetcher).toHaveBeenCalledTimes(1);

        rerender({ key: 'b' });
        await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    });

    it('실패하면 서버 사유를 토스트로 알리고 rows는 비운다', async () => {
        const fetcher = vi.fn().mockRejectedValue(new Error('권한이 없습니다.'));

        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '통계를 불러오지 못했습니다.' }),
        );

        await waitFor(() => expect(result.current.loading).toBe(false));
        expect(toastError).toHaveBeenCalledWith('권한이 없습니다.');
        expect(result.current.rows).toEqual([]);
    });

    it('언마운트 뒤 도착한 응답은 상태에 쓰지 않는다', async () => {
        let resolve!: (v: { rows: unknown[] }) => void;
        const fetcher = vi.fn().mockReturnValue(new Promise((r) => { resolve = r; }));

        const { unmount } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );

        unmount();
        // 언마운트 뒤 도착 — React가 경고를 내지 않아야 하고, 아무 일도 없어야 한다.
        await act(async () => { resolve({ rows: [{ id: 'late' }] }); });

        expect(toastError).not.toHaveBeenCalled();
    });
});

describe('엑셀 내보내기', () => {
    it('성공하면 성공 토스트를 띄우고 exporting을 되돌린다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [] });
        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.runExport(async () => true, '엑셀 집계 보고서가 다운로드되었습니다.');
        });

        expect(toastSuccess).toHaveBeenCalledWith('엑셀 집계 보고서가 다운로드되었습니다.');
        expect(result.current.exporting).toBe(false);
    });

    it('내보내기가 false를 돌려주면 성공 토스트를 띄우지 않는다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [] });
        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.runExport(async () => false, '성공');
        });

        expect(toastSuccess).not.toHaveBeenCalled();
    });

    it('내보내기가 던지면 사유를 토스트로 알리고 exporting을 되돌린다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [] });
        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );
        await waitFor(() => expect(result.current.loading).toBe(false));

        await act(async () => {
            await result.current.runExport(async () => { throw new Error('시트가 너무 큽니다.'); }, '성공');
        });

        expect(toastError).toHaveBeenCalledWith('시트가 너무 큽니다.');
        expect(result.current.exporting).toBe(false);
    });
});

describe('사이드바', () => {
    it('기본은 열려 있고 토글된다', async () => {
        const fetcher = vi.fn().mockResolvedValue({ rows: [] });
        const { result } = renderHook(() =>
            useStatsTab({ ...RANGE, categoryIds: undefined, selectionKey: '', fetcher, errorMessage: '실패' }),
        );

        expect(result.current.isSidebarOpen).toBe(true);
        act(() => { result.current.setIsSidebarOpen(false); });
        expect(result.current.isSidebarOpen).toBe(false);
    });
});
