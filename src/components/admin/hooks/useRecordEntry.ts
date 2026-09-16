import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { useConfirm } from '../../../hooks/useConfirm';
import { useFiscalYear } from '../../../hooks/useFiscalYear';
import { useOfflineQueue } from '../../../hooks/useOfflineQueue';
import { useLoadNotice, resetLoadNotice } from '../../../hooks/useLoadNotice';
import { getCategories } from '../../../lib/api/categories';
import {
  bulkDeletePerformanceRecords,
  bulkUpdatePerformanceRecords,
  deletePerformanceRecord,
  getPerformanceRecords,
  type BulkUpdatePatch,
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
  // 첫 조회가 성공했는지. 저장·필터 변경으로 목록을 다시 불러올 때는 알리지 않는다.
  const [loadedOnce, setLoadedOnce] = useState(false);

  const [{ from, to }, setRange] = useState(() => fiscalYearRangeStr(year));
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<RecordType | ''>('');
  const [search, setSearch] = useState('');
  // 체크박스로 고른 실적 id. 화면에서 사라진 행(필터 변경·삭제 후)은 아래 effect가 정리한다.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkUpdating, setBulkUpdating] = useState(false);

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
      .then((rows) => { setRecords(rows); setLoadedOnce(true); })
      .catch(() => toast.error('실적 목록을 불러오지 못했습니다.'))
      .finally(() => setLoadingRecs(false));
  }, [from, to, categoryFilter, typeFilter]);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  /**
   * 화면에 처음 들어왔을 때 한 번만 알린다.
   *
   * 이 목록은 실적을 저장할 때마다, 기간·유형 필터를 만질 때마다 다시 불러온다.
   * 그때마다 알리면 저장 성공 알림과 겹쳐 두 개가 연달아 올라오고, 그러면 둘 다
   * 읽지 않게 된다. 화면을 떠날 때 기록을 지워, 다시 들어오면 한 번은 알린다.
   */
  useLoadNotice('record-entry', loadedOnce, '실적 목록을 불러왔습니다.');
  useEffect(() => () => resetLoadNotice('record-entry'), []);

  // 사업 드롭다운: 이름을 라벨로, 상위 경로를 보조 설명으로 둔다.
  // 동명 사업은 경로 없이는 구분이 안 되고, 경로가 있으면 팀 이름으로도 검색된다
  // (실적 입력 패널의 사업 검색과 같은 표기).
  const categoryOptions = useMemo(
    () =>
      categories
        .map((c) => ({ id: c.id, label: c.name, sublabel: c.path }))
        .sort((a, b) => a.label.localeCompare(b.label, 'ko')),
    [categories],
  );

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

  // 목록에 없는 id가 선택에 남아 있으면 "3건 선택"인데 화면에는 1건만 체크돼 보인다.
  // 필터·검색·삭제로 목록이 바뀔 때마다 보이는 행만 남긴다.
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.length === 0) return prev;
      const visible = new Set(filtered.map((r) => r.id));
      const next = prev.filter((id) => visible.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [filtered]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  // 일괄 수정 모달이 "지금 무엇이 선택됐나"를 보여주려면 행 자체가 필요하다.
  const selectedRecords = useMemo(
    () => filtered.filter((r) => selectedIdSet.has(r.id)),
    [filtered, selectedIdSet],
  );

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }, []);

  /** 헤더 체크박스 — 화면에 보이는 행 전체를 켜거나 끈다. */
  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => (prev.length === filtered.length ? [] : filtered.map((r) => r.id)));
  }, [filtered]);

  const clearSelection = useCallback(() => setSelectedIds([]), []);

  const allSelected = filtered.length > 0 && selectedIds.length === filtered.length;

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

  /** 체크한 실적을 한 번에 삭제한다. 권한 밖 건은 서버가 건너뛰고 사유를 돌려준다. */
  async function handleBulkDelete() {
    if (selectedIds.length === 0) return;
    const ok = await confirm({
      message: `선택한 실적 ${selectedIds.length}건을 삭제하시겠습니까?`,
      confirmColor: 'danger',
    });
    if (ok !== true) return;

    setBulkDeleting(true);
    try {
      const result = await bulkDeletePerformanceRecords(selectedIds);
      if (result.deleted > 0) {
        toast.success(`${result.deleted}건을 삭제했습니다.`);
      }
      if (result.skipped.length > 0) {
        // 왜 덜 지워졌는지 모르면 사용자는 같은 시도를 반복한다. 사유를 그대로 보여준다.
        const reasons = [...new Set(result.skipped.map((s) => s.reason))].join(' / ');
        toast.error(`${result.skipped.length}건은 삭제하지 못했습니다. ${reasons}`, { duration: 6000 });
      }
      setSelectedIds([]);
      await fetchRecords();
      return result;
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '일괄 삭제에 실패했습니다.');
      return undefined;
    } finally {
      setBulkDeleting(false);
    }
  }

  /**
   * 체크한 실적의 날짜·회차 등을 한 번에 고친다.
   *
   * 일괄 등록으로 넣은 수십 건의 회차를 잘못 골랐을 때 하나씩 눌러 고치던 것을 없앤다.
   * 삭제와 달리 확인창을 띄우지 않는다 — 모달에서 "무엇을 무엇으로" 바꿀지 이미 골랐고,
   * 되돌리려면 같은 기능으로 다시 바꾸면 된다.
   */
  async function handleBulkUpdate(patch: BulkUpdatePatch) {
    if (selectedIds.length === 0) return;

    setBulkUpdating(true);
    try {
      const result = await bulkUpdatePerformanceRecords(selectedIds, patch);
      if (result.updated > 0) {
        toast.success(`${result.updated}건을 수정했습니다.`);
      }
      if (result.skipped.length > 0) {
        // 왜 덜 바뀌었는지 모르면 사용자는 같은 시도를 반복한다. 사유를 그대로 보여준다.
        const reasons = [...new Set(result.skipped.map((s) => s.reason))].join(' / ');
        toast.error(`${result.skipped.length}건은 수정하지 못했습니다. ${reasons}`, { duration: 6000 });
      }
      if (result.updated > 0) setSelectedIds([]);
      await fetchRecords();
      return result;
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '일괄 수정에 실패했습니다.');
      return undefined;
    } finally {
      setBulkUpdating(false);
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
    selectedIds,
    selectedIdSet,
    selectedRecords,
    allSelected,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    bulkDeleting,
    handleBulkDelete,
    bulkUpdating,
    handleBulkUpdate,
  };
}
