import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../../../../lib/api/errorMessage';
import { useLoadNotice } from '../../../../hooks/useLoadNotice';

interface Params<TRow> {
    from: string;
    to: string;
    categoryIds: string[] | undefined;
    /**
     * 선택이 바뀐 것을 알리는 키. categoryIds 배열은 매 렌더 새 참조라 의존성으로 쓸 수 없다
     * (useCategorySelection이 checkedIdsKey로 이미 만들어 둔다).
     */
    selectionKey: string;
    fetcher: (p: { from: string; to: string; categoryIds: string[] | undefined }) => Promise<{
        rows: TRow[];
        /**
         * 서버가 단계별로 미리 접어 준 행. 실인원은 합이 아니라 합집합이라
         * 화면에서 만들 수 없다(2026-09-06 중복 집계 수정). 주지 않는 탭도 있다.
         */
        groupsByDepth?: Record<number, TRow[]>;
    }>;
    /** 서버가 사유를 주지 않을 때 쓸 문구. */
    errorMessage: string;
    /**
     * 첫 조회가 성공했을 때 한 번 띄울 문구. 화면 단위로 한 번이다
     * (기간·사업을 만질 때마다 띄우면 읽지 않게 된다 — useLoadNotice 주석 참고).
     */
    loadedMessage?: string;
    /** 그 알림을 묶을 화면 키. loadedMessage와 함께 넘긴다. */
    noticeKey?: string;
}

/**
 * 통계 탭 3종이 똑같이 되풀이하던 것 — 조회·로딩·내보내기·사이드바.
 *
 * AgeStatsTab·CategoryStatsTab·ClientStatsTab이 (a) rows·loading·exporting 상태,
 * (b) cancelled 가드를 단 조회 useEffect, (c) 엑셀 내보내기 try/catch/finally를
 * 변수명만 바꿔 각자 들고 있었다. 세 벌을 따로 고치다 보니 한 곳만 서버 에러 문구를
 * 살리고 나머지는 버리는 식의 어긋남도 생겼다.
 *
 * 그룹화·집계 같은 탭별 로직은 여기 넣지 않는다 — 진짜 다른 부분이다.
 */
export function useStatsTab<TRow>({
    from, to, categoryIds, selectionKey, fetcher, errorMessage,
    loadedMessage, noticeKey,
}: Params<TRow>) {
    const [rows, setRows] = useState<TRow[]>([]);
    const [groupsByDepth, setGroupsByDepth] = useState<Record<number, TRow[]>>({});
    const [loading, setLoading] = useState(false);
    // 첫 조회가 성공했는지. 실패는 세지 않는다 — 실패는 실패 알림이 따로 말한다.
    const [loadedOnce, setLoadedOnce] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        fetcher({ from, to, categoryIds })
            .then((res) => {
                if (cancelled) return;
                setRows(res.rows);
                setGroupsByDepth(res.groupsByDepth ?? {});
                setLoadedOnce(true);
            })
            .catch((err) => {
                if (cancelled) return;
                setRows([]);
                setGroupsByDepth({});
                toast.error(getApiErrorMessage(err, errorMessage));
            })
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
        // categoryIds는 selectionKey로 대표한다. fetcher·errorMessage는 렌더마다
        // 새로 만들어져도 의미가 같으므로 의존성에서 뺀다.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [from, to, selectionKey]);

    useLoadNotice(noticeKey ?? '', Boolean(loadedMessage && noticeKey) && loadedOnce, loadedMessage ?? '');

    /**
     * 엑셀 내보내기 공통 껍데기.
     * @param run 실제 다운로드. 성공하면 true를 돌려준다(downloadXlsx 계열 규약).
     */
    const runExport = useCallback(async (run: () => Promise<boolean>, successMessage: string) => {
        setExporting(true);
        try {
            if (await run()) toast.success(successMessage);
        } catch (err) {
            toast.error(getApiErrorMessage(err, '다운로드 중 오류가 발생했습니다.'));
        } finally {
            setExporting(false);
        }
    }, []);

    return { rows, groupsByDepth, loading, exporting, runExport, isSidebarOpen, setIsSidebarOpen };
}
