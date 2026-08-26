import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../hooks/useConfirm';
import { useFiscalYear } from '../../../hooks/useFiscalYear';
import { useOfflineQueue } from '../../../hooks/useOfflineQueue';
import { getCategories } from '../../../lib/api/categories';
import {
  deletePerformanceRecord,
  getPerformanceRecords,
} from '../../../lib/api/performance';
import type { CategoryNode } from '../../../types/category';
import type { RecordType, PerformanceRecord } from '../../../types/performance';
import { fiscalYearRangeStr } from '../../../lib/dateUtils';

export function useRecordEntry() {
  const { confirm } = useConfirm();
  // 사업 목록·조회 구간은 기관이 선언한 활성 회계연도를 따른다.
  // (사업 관리와 같은 기준 — 여기만 '올해' 고정이라 다른 연도로 등록한 사업이 안 보였다)
  const { year, currentYear } = useFiscalYear();

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [loadingCats, setLoadingCats] = useState(true);
  const [loadingRecs, setLoadingRecs] = useState(true);

  const [{ from, to }, setRange] = useState(() => fiscalYearRangeStr(year));
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<RecordType | ''>('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    setLoadingCats(true);
    // myScope=true: 강사·팀장은 담당(팀) 사업만, 관리자는 배정과 무관하게 전체
    getCategories(year, true)
      .then((rows) => setCategories(rows.filter((c) => c.isLeaf && c.isActive)))
      .catch(() => toast.error('사업 목록을 불러오지 못했습니다.'))
      .finally(() => setLoadingCats(false));
  }, [year]);

  // 활성 회계연도는 기관 설정을 읽어온 뒤 확정되므로(초기값은 올해) 확정 시점에 구간을 옮긴다.
  // 값이 같으면 같은 객체를 유지해 실적 재조회가 헛돌지 않게 한다.
  useEffect(() => {
    const next = fiscalYearRangeStr(year);
    setRange((prev) => (prev.from === next.from && prev.to === next.to ? prev : next));
  }, [year]);

  const fetchRecords = useCallback(() => {
    setLoadingRecs(true);
    return getPerformanceRecords({
      from,
      to,
      ...(categoryFilter ? { categoryId: categoryFilter } : {}),
      ...(typeFilter ? { recordType: typeFilter as RecordType } : {}),
    })
      .then(setRecords)
      .catch(() => toast.error('실적 목록을 불러오지 못했습니다.'))
      .finally(() => setLoadingRecs(false));
  }, [from, to, categoryFilter, typeFilter]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  // 사업 드롭다운 라벨: 사업명이 유일하면 이름만, 중복이면 path를 덧붙여 구분.
  const categoryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    categories.forEach((c) => counts.set(c.name, (counts.get(c.name) ?? 0) + 1));
    return categories
      .map((c) => ({
        id: c.id,
        label: (counts.get(c.name) ?? 0) > 1 ? `${c.name} — ${c.path}` : c.name,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ko'));
  }, [categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => {
      const name =
        r.client?.name ?? r.partner?.name ?? r.participant?.name ?? '';
      const cat = r.category?.name ?? '';
      const note = r.note ?? '';
      return (
        name.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q) ||
        note.toLowerCase().includes(q)
      );
    });
  }, [records, search]);

  const { isOnline, queue, syncing, syncAll } = useOfflineQueue();

  async function handleDelete(id: string) {
    const ok = await confirm({
      message: '이 실적을 삭제하시겠습니까?',
      confirmColor: 'danger',
    });
    if (ok !== true) return;
    try {
      await deletePerformanceRecord(id);
      toast.success('삭제되었습니다.');
      fetchRecords();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '삭제에 실패했습니다.');
    }
  }

  return {
    year,
    currentYear,
    categories,
    records,
    loadingCats,
    loadingRecs,
    from,
    to,
    setRange,
    categoryFilter,
    setCategoryFilter,
    typeFilter,
    setTypeFilter,
    search,
    setSearch,
    categoryOptions,
    filtered,
    isOnline,
    queue,
    syncing,
    syncAll,
    fetchRecords,
    handleDelete,
  };
}
