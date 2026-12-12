import { useState, useCallback, useMemo } from 'react';
import { useAuth } from '../../../hooks/useAuth';
import { useAsyncData } from '../../../hooks/useAsyncData';
import { getPerformanceRecords, deletePerformanceRecord } from '../../../lib/api/performance';
import type { PerformanceRecord } from '../../../types/performance';
import { useConfirm } from '../../../hooks/useConfirm';
import toast from 'react-hot-toast';
import { matchesSearch } from '../../../lib/searchMatch';

const EMPTY_RECORDS: PerformanceRecord[] = [];

/** 기간 선택값 — 'all'(전체), 'YYYY-MM'(그 달), 'custom'(기간 직접 지정). */
export const CUSTOM_PERIOD = 'custom';

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 'YYYY-MM' → 그 달 첫날~마지막 날. */
function monthRange(month: string): { from: string; to: string } {
    const [y, m] = month.split('-').map(Number);
    const last = new Date(y, m, 0).getDate();
    return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

const isDateStr = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

export function useMyRecords() {
    const { user } = useAuth();
    const uid = user?.uid;
    const [expandedId, setExpandedId] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedMonth, setSelectedMonth] = useState(() => ymd(new Date()).slice(0, 7));
    // 기간 직접 지정 — 기본은 이번 달 1일~오늘
    const [customFrom, setCustomFrom] = useState(() => `${ymd(new Date()).slice(0, 7)}-01`);
    const [customTo, setCustomTo] = useState(() => ymd(new Date()));
    const [selectedCategory, setSelectedCategory] = useState('all');
    const [showSearch, setShowSearch] = useState(false);

    const { confirm } = useConfirm();

    /**
     * 고른 기간. null 이면 기간 조건 없이(전체) 본다.
     *
     * 예전에는 기관 전체 최근 1000건을 받아 화면에서 내 것·그 달 것을 골랐다. 실적이 많은
     * 기관에서는 내가 입력한 예전 실적이 상한 밖으로 밀려 목록에도 월 선택지에도 나오지
     * 않았다(2026-12). 이제 서버가 내 것(mine=1)을 그 기간만큼 돌려준다.
     */
    const rangeError = selectedMonth === CUSTOM_PERIOD
        ? (!isDateStr(customFrom) || !isDateStr(customTo)
            ? '시작일과 종료일을 모두 고르세요.'
            : customFrom > customTo ? '시작일이 종료일보다 늦습니다.' : null)
        : null;
    const range = useMemo(() => {
        if (selectedMonth === 'all') return null;
        if (selectedMonth === CUSTOM_PERIOD) return rangeError ? null : { from: customFrom, to: customTo };
        return monthRange(selectedMonth);
    }, [selectedMonth, customFrom, customTo, rangeError]);

    // 본인이 등록한 실적만 — 서버가 좁히고(mine=1), 예전 서버를 대비해 화면에서도 한 번 더 거른다.
    const onlyMine = useCallback((data: PerformanceRecord[]) => data.filter(r => r.createdById === uid), [uid]);
    const onLoadError = useCallback((err: unknown) => {
        console.error('실적 로드 실패:', err);
        toast.error('실적 기록을 불러오는데 실패했습니다.');
    }, []);

    // 전체(기간 없음) — '전체 월' 목록과 월·사업 선택지를 만든다.
    const fetchMyRecords = useCallback(
        async () => onlyMine(await getPerformanceRecords({ mine: '1' })),
        [onlyMine],
    );
    const { data, loading, setData } = useAsyncData(fetchMyRecords, {
        skip: !uid,
        initialData: EMPTY_RECORDS,
        onError: onLoadError,
    });

    // 고른 기간 — 서버에서 그 기간만 받아 온다.
    const rangeKey = range ? `${range.from}~${range.to}` : '';
    const fetchRangeRecords = useCallback(async () => {
        if (!range) return EMPTY_RECORDS;
        return onlyMine(await getPerformanceRecords({ mine: '1', from: range.from, to: range.to }));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rangeKey, onlyMine]);
    const { data: rangeData, loading: rangeLoading, setData: setRangeData } = useAsyncData(fetchRangeRecords, {
        skip: !uid || !range,
        initialData: EMPTY_RECORDS,
        onError: onLoadError,
    });

    const records = data ?? EMPTY_RECORDS;

    const handleDelete = async (id: string) => {
        if (!await confirm({ message: '이 실적 기록을 정말 삭제하시겠습니까?\n삭제된 실적은 복구할 수 없습니다.', confirmColor: 'danger' })) return;
        try {
            await deletePerformanceRecord(id);
            toast.success('실적 기록이 성공적으로 삭제되었습니다.');
            setData(prev => (prev ?? []).filter(r => r.id !== id));
            setRangeData(prev => (prev ?? []).filter(r => r.id !== id));
        } catch (err) {
            console.error('실적 삭제 실패:', err);
            toast.error('실적 기록 삭제에 실패했습니다.');
        }
    };

    const handleToggleSearch = () => {
        setShowSearch(prev => {
            if (prev) setSearchQuery('');
            return !prev;
        });
    };

    /**
     * 지금 보여 줄 원본. 기간을 고른 직후 서버 응답이 오기 전에는 전체 목록에서 그 기간을
     * 골라 먼저 보여 준다 — 그 사이 빈 화면이나 직전 기간 목록이 깜빡이지 않게.
     */
    const sourceRecords = useMemo(() => {
        if (selectedMonth === CUSTOM_PERIOD && rangeError) return EMPTY_RECORDS;
        if (!range) return records;
        const src = rangeLoading ? records : (rangeData ?? EMPTY_RECORDS);
        return src.filter(r => {
            const day = r.date.slice(0, 10);
            return day >= range.from && day <= range.to;
        });
    }, [records, rangeData, rangeLoading, range, selectedMonth, rangeError]);

    const monthOptions = useMemo(() => {
        const months = new Set<string>();
        records.forEach(rec => {
            const d = new Date(rec.date);
            if (!isNaN(d.getTime())) months.add(`${d.getFullYear()}-${pad(d.getMonth() + 1)}`);
        });
        return Array.from(months).sort().reverse();
    }, [records]);

    const categoryOptions = useMemo(() => {
        const cats = new Set<string>();
        [...records, ...(rangeData ?? [])].forEach(rec => {
            if (rec.category?.name) cats.add(rec.category.name);
        });
        return Array.from(cats).sort();
    }, [records, rangeData]);

    const finalRecords = useMemo(() => {
        return sourceRecords.filter(rec => {
            if (searchQuery.trim() && !matchesSearch(
                searchQuery,
                rec.category?.name,
                rec.client?.name,
                rec.partner?.name,
                rec.participant?.name,
                rec.note,
            )) return false;
            if (selectedCategory !== 'all') {
                if ((rec.category?.name || '기타 사업') !== selectedCategory) return false;
            }
            return true;
        });
    }, [sourceRecords, searchQuery, selectedCategory]);

    const totalParticipants = useMemo(() => {
        return finalRecords.reduce((sum, r) => {
            if (r.headCount != null) return sum + r.headCount;
            const m = (r.freeMaleCount ?? 0) + (r.paidMaleCount ?? 0);
            const f = (r.freeFemaleCount ?? 0) + (r.paidFemaleCount ?? 0);
            if (m + f > 0) return sum + (m + f);
            return sum + (r.clientId ? 1 : 0);
        }, 0);
    }, [finalRecords]);

    return {
        records,
        loading,
        rangeLoading: !!range && rangeLoading,
        expandedId,
        setExpandedId,
        searchQuery,
        setSearchQuery,
        selectedMonth,
        setSelectedMonth,
        customFrom,
        setCustomFrom,
        customTo,
        setCustomTo,
        rangeError,
        selectedCategory,
        setSelectedCategory,
        showSearch,
        handleToggleSearch,
        handleDelete,
        finalRecords,
        monthOptions,
        categoryOptions,
        totalParticipants
    };
}
