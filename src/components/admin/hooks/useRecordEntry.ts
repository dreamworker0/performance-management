import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../hooks/useConfirm';
import { useOfflineQueue } from '../../../hooks/useOfflineQueue';
import { getCategories } from '../../../lib/api/categories';
import {
  deletePerformanceRecord,
  getPerformanceRecords,
} from '../../../lib/api/performance';
import type { CategoryNode } from '../../../types/category';
import type { RecordType, PerformanceRecord } from '../../../types/performance';

// 이번 달의 1일·말일을 YYYY-MM-DD로 반환
function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const from = new Date(y, m, 1).toISOString().slice(0, 10);
  const to = new Date(y, m + 1, 0).toISOString().slice(0, 10);
  return { from, to };
}

export function useRecordEntry() {
  const { confirm } = useConfirm();

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [loadingCats, setLoadingCats] = useState(true);
  const [loadingRecs, setLoadingRecs] = useState(true);

  const [{ from, to }, setRange] = useState(defaultRange());
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<RecordType | ''>('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    setLoadingCats(true);
    getCategories(undefined, true)  // myScope=true: 내 담당 또는 팀 담당 사업만
      .then((rows) => setCategories(rows.filter((c) => c.isLeaf && c.isActive)))
      .catch(() => toast.error('사업 목록을 불러오지 못했습니다.'))
      .finally(() => setLoadingCats(false));
  }, []);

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
