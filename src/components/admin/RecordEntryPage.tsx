import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import type { RecordType, PerformanceRecord } from '../../types/performance';
import RecordBulkUploadModal from './RecordBulkUploadModal';
import RecordBulkRegisterModal from './RecordBulkRegisterModal';
import RecordBulkEditModal from './RecordBulkEditModal';
import RecordCreatePanel from './RecordCreatePanel';
import RecordDetailPanel from './RecordDetailPanel';
import {
  RecordRow,
  AggregateRow,
  PartnerRow,
  StaffRow,
  SelectAllHeaderCell,
  SortableHeaderCell,
} from './RecordTableHelpers';
import type { RecordSortKey } from './recordSort';
import SearchableSelect from '../common/SearchableSelect';
import { useRecordEntry } from './hooks/useRecordEntry';
import { DATE_INPUT_MAX, isSupportedDateInput } from '../../lib/dateUtils';
import { parseRecordsFilter } from '../../lib/recordsLink';
import { datePasteHandler } from '../../lib/datePaste';

const TABS: Array<{ type: RecordType | ''; label: string }> = [
  { type: '', label: '전체' },
  { type: 'INDIVIDUAL', label: '개별' },
  { type: 'ATTENDANCE', label: '출석' },
  { type: 'AGGREGATE', label: '인원·건수' },
  { type: 'PARTNER', label: '단체' },
  { type: 'STAFF', label: '직원' },
];

type PanelMode =
  | { type: 'empty' }
  // seq — [+ 실적 입력]을 누를 때마다 바뀐다. 그때 고른 사업으로 패널을 새로 열기 위해서다.
  | { type: 'create'; seq: number }
  | { type: 'view'; record: PerformanceRecord };

export default function RecordEntryPage() {
  // 현황판의 "미지정 실적 보기"로 들어오면 그 기간·조건으로 연다.
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialFilter] = useState(() => parseRecordsFilter(searchParams));
  // 읽은 뒤에는 주소에서 지운다 — 남겨 두면 필터를 끄고 새로고침했을 때 다시 켜진다.
  useEffect(() => {
    if (initialFilter) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 처음 열릴 때 한 번만
  }, []);
  const {
    year,
    currentYear,
    categories,
    loadingCats,
    loadingRecs,
    from,
    to,
    setRange,
    categoryFilter,
    setCategoryFilter,
    typeFilter,
    setTypeFilter,
    sort,
    toggleSort,
    search,
    setSearch,
    unsetPaidOnly,
    setUnsetPaidOnly,
    categoryOptions,
    filtered,
    counts,
    truncated,
    listLimit,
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
  } = useRecordEntry(initialFilter);

  const [showUpload, setShowUpload] = useState(false);
  const [showBulkRegister, setShowBulkRegister] = useState(false);
  const [showBulkEdit, setShowBulkEdit] = useState(false);
  const [panel, setPanel] = useState<PanelMode>({ type: 'empty' });

  // 정렬 머리글 — 탭마다 열 구성이 달라 네 군데에서 쓴다.
  const sortTh = (label: string, key: RecordSortKey, align?: 'right') => (
    <SortableHeaderCell label={label} sortKey={key} sort={sort} onSort={toggleSort} align={align} />
  );

  function openCreate() {
    setPanel({ type: 'create', seq: Date.now() });
  }

  function selectRecord(r: PerformanceRecord) {
    setPanel({ type: 'view', record: r });
  }

  function handleUpdated(updated: PerformanceRecord) {
    // 목록은 다시 불러오고, 패널은 서버가 돌려준 값으로 바로 갱신한다.
    void fetchRecords();
    setPanel({ type: 'view', record: updated });
  }

  function closePanel() {
    setPanel({ type: 'empty' });
  }

  async function handleRowDelete(id: string) {
    await handleDelete(id);
    // 패널이 같은 레코드를 보고 있었다면 닫는다
    if (panel.type === 'view' && panel.record.id === id) {
      setPanel({ type: 'empty' });
    }
  }

  const isSelected = (id: string) => panel.type === 'view' && panel.record.id === id;

  return (
    <div className="p-4 space-y-4">
      {/* 오프라인 상태 경고 배너 */}
      {!isOnline && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-lg text-amber-800 dark:text-amber-300 text-sm flex items-center justify-between shadow-sm animate-pulse">
          <div className="flex items-center gap-2">
            <span className="text-base">⚠️</span>
            <span>현재 오프라인 상태입니다. 새로 입력하는 실적은 디바이스 임시 보관함에 안전하게 자동 저장됩니다.</span>
          </div>
          <span className="text-xs px-2.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/30 font-medium">임시보관: {queue.length}건</span>
        </div>
      )}

      {/* 온라인 복구 시 동기화 추천 배너 */}
      {isOnline && queue.length > 0 && (
        <div className="p-3.5 bg-primary-50 dark:bg-primary-950/20 border border-primary-200 dark:border-primary-900/50 rounded-lg text-primary-800 dark:text-primary-300 text-sm flex items-center justify-between shadow-sm">
          <div className="flex items-center gap-2">
            <span className="text-base">💾</span>
            <span>인터넷 연결이 원활합니다. 임시 보관된 오프라인 실적 <strong>{queue.length}건</strong>을 RDBMS로 안전하게 보낼 수 있습니다.</span>
          </div>
          <button
            onClick={() => {
              toast.promise(syncAll(), {
                loading: '실적 동기화 중...',
                success: '동기화 처리가 완료되었습니다.',
                error: '일부 실적 동기화 중 오류가 발생했습니다.',
              }).then(() => { void fetchRecords(); });
            }}
            disabled={syncing}
            className="px-3.5 py-1.5 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-xs font-semibold rounded shadow-sm hover:shadow active:scale-95 transition-all"
          >
            {syncing ? '동기화 중...' : '지금 동기화'}
          </button>
        </div>
      )}

      {/* 활성 회계연도가 올해가 아닐 때 — 사업 목록·조회 구간·저장 가능 일자가 모두 그 연도 기준이다.
          말없이 다른 연도를 보여주면 "사업이 안 보인다"로 돌아오므로 화면에 드러낸다. */}
      {year !== currentYear && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-lg text-amber-800 dark:text-amber-300 text-sm flex items-start gap-2 shadow-sm">
          <span className="text-base leading-none mt-0.5">📅</span>
          <span>
            기관 설정의 활성 회계연도가 <strong>{year}년</strong>입니다. 사업 목록·조회 구간·실적 일자가 모두{' '}
            {year}년 기준입니다. {currentYear}년 실적을 입력하려면 기관 설정에서 활성 회계연도를 바꿔 주세요.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">
            실적 입력
          </h1>
          {year !== currentYear && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
              {year}년도
            </span>
          )}
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            {(typeFilter ? counts?.byType[typeFilter] : counts?.total) ?? filtered.length}건
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowUpload(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="엑셀(.xlsx)로 인원·건수 실적 일괄 업로드"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M7 10l5-5m0 0l5 5m-5-5v12"
              />
            </svg>
            일괄 업로드
          </button>
          <button
            onClick={() => setShowBulkRegister(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="표에 직접 타이핑·붙여넣어 일괄 등록"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            일괄 등록
          </button>
          <button
            onClick={openCreate}
            className="px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
          >
            + 실적 입력
          </button>
        </div>
      </div>

      {/* 필터 바 */}
      <div className="flex flex-wrap items-end gap-3 p-3 bg-surface-50 dark:bg-surface-800/50 rounded-lg border border-surface-200 dark:border-surface-700">
        <div>
          <p className="text-xs text-surface-500 mb-1">시작일</p>
          <input
            type="date"
            max={DATE_INPUT_MAX}
            value={from}
            onChange={(e) => {
              if (isSupportedDateInput(e.target.value)) setRange((r) => ({ ...r, from: e.target.value }));
            }}
            onPaste={datePasteHandler((v) => setRange((r) => ({ ...r, from: v })))}
            className="px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">종료일</p>
          <input
            type="date"
            max={DATE_INPUT_MAX}
            value={to}
            onChange={(e) => {
              if (isSupportedDateInput(e.target.value)) setRange((r) => ({ ...r, to: e.target.value }));
            }}
            onPaste={datePasteHandler((v) => setRange((r) => ({ ...r, to: v })))}
            className="px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <p className="text-xs text-surface-500 mb-1">사업</p>
          <SearchableSelect
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={categoryOptions}
            emptyOptionLabel="전체 사업"
            placeholder="사업명·팀으로 검색"
            disabled={loadingCats}
            aria-label="사업 선택"
          />
        </div>

        <div className="flex-1 min-w-[200px]">
          <p className="text-xs text-surface-500 mb-1">검색</p>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="이름·사업·내용으로 검색"
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </div>

        <label
          className="flex items-center gap-2 min-h-12 text-sm text-surface-700 dark:text-surface-300 cursor-pointer select-none"
          title="개별·출석·단체 실적 가운데 유료/무료를 고르지 않은 것만 봅니다"
        >
          <input
            type="checkbox"
            checked={unsetPaidOnly}
            onChange={(e) => setUnsetPaidOnly(e.target.checked)}
            className="w-4 h-4 accent-primary-600"
          />
          유료/무료 미지정만 보기
        </label>
      </div>

      {/* 유형 탭 */}
      <div className="flex items-center gap-0 border-b border-surface-200 dark:border-surface-700 overflow-x-auto">
        {TABS.map(({ type, label }) => {
          // 받아 온 배열을 세면 1000건 상한이 그대로 뱃지가 된다 — 세는 일은 서버가 한다.
          const count = type ? counts?.byType[type] ?? 0 : counts?.total ?? 0;
          const isActive = typeFilter === type;
          return (
            <button
              key={type || 'all'}
              onClick={() => setTypeFilter(type)}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                isActive
                  ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-surface-500 hover:text-surface-700 dark:hover:text-surface-300'
              }`}
            >
              {label}
              {count > 0 && (
                <span
                  className={`ml-1.5 text-xs px-1.5 py-0.5 rounded-full ${
                    isActive
                      ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                      : 'bg-surface-100 text-surface-500 dark:bg-surface-700 dark:text-surface-400'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 목록이 상한에서 잘렸을 때. 화면에 없는 실적이 있다는 것을 말하지 않으면
          "입력한 실적이 사라졌다"로 되돌아온다. */}
      {truncated && (
        <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 text-sm text-amber-800 dark:text-amber-300">
          날짜가 가장 최근인 {listLimit.toLocaleString()}건만 표에 올렸습니다
          {counts?.total ? ` (조건에 맞는 실적 ${counts.total.toLocaleString()}건 중)` : ''}. 기간을
          좁히거나 사업·검색어로 범위를 줄이면 나머지도 볼 수 있습니다. 검색은 표에 올라온 것만이
          아니라 조건에 맞는 실적 전체에서 찾습니다. 머리글 정렬은 표에 올라온 실적 안에서 순서를 바꿉니다.
        </div>
      )}

      {unsetPaidOnly && filtered.length > 0 && selectedIds.length === 0 && (
        <p className="text-sm text-surface-600 dark:text-surface-400">
          표 머리글의 체크박스로 모두 고른 뒤 [선택 수정]에서 유료/무료를 한 번에 지정할 수 있습니다.
        </p>
      )}

      {/* 선택 액션 바 — 체크된 실적이 있을 때만 나타난다 */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-primary-50 dark:bg-primary-950/20 border border-primary-200 dark:border-primary-900/50 rounded-lg">
          <span className="text-sm text-primary-800 dark:text-primary-300">
            <strong>{selectedIds.length}건</strong> 선택됨
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={clearSelection}
              disabled={bulkDeleting || bulkUpdating}
              className="px-3 py-1.5 text-xs font-medium rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 hover:bg-surface-100 dark:hover:bg-surface-800 disabled:opacity-50"
            >
              선택 해제
            </button>
            <button
              onClick={() => setShowBulkEdit(true)}
              disabled={bulkDeleting || bulkUpdating}
              className="px-3 py-1.5 text-xs font-semibold rounded bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50"
            >
              선택 {selectedIds.length}건 수정
            </button>
            <button
              onClick={() => {
                void handleBulkDelete().then((result) => {
                  // 상세 패널이 방금 지운 실적을 보고 있으면 닫는다.
                  if (
                    result &&
                    result.deleted > 0 &&
                    panel.type === 'view' &&
                    !result.skipped.some((x) => x.id === panel.record.id) &&
                    selectedIdSet.has(panel.record.id)
                  ) {
                    setPanel({ type: 'empty' });
                  }
                });
              }}
              disabled={bulkDeleting || bulkUpdating}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
            >
              {bulkDeleting && (
                <svg className="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
              )}
              {bulkDeleting ? '삭제 중...' : `선택 ${selectedIds.length}건 삭제`}
            </button>
          </div>
        </div>
      )}

      {/* 좌측 목록 + 우측 상세 패널 */}
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_440px] gap-4">
        {/* 데이터 테이블 */}
        <div className="border border-surface-200 dark:border-surface-700 rounded-lg overflow-hidden bg-white dark:bg-surface-900">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-50 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700">
                {typeFilter === 'AGGREGATE' ? (
                  <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                    <SelectAllHeaderCell
                      allSelected={allSelected}
                      someSelected={selectedIds.length > 0}
                      onToggle={toggleSelectAll}
                      disabled={filtered.length === 0}
                    />
                    {sortTh('날짜', 'date')}
                    {sortTh('사업', 'category')}
                    <th className="px-3 py-2 font-medium text-right">무료(남)</th>
                    <th className="px-3 py-2 font-medium text-right">무료(여)</th>
                    <th className="px-3 py-2 font-medium text-right">유료(남)</th>
                    <th className="px-3 py-2 font-medium text-right">유료(여)</th>
                    <th className="px-3 py-2 font-medium text-right">미상</th>
                    {sortTh('합계', 'total', 'right')}
                    {sortTh('회차', 'session')}
                    <th className="px-3 py-2 font-medium w-16"></th>
                  </tr>
                ) : typeFilter === 'PARTNER' ? (
                  <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                    <SelectAllHeaderCell
                      allSelected={allSelected}
                      someSelected={selectedIds.length > 0}
                      onToggle={toggleSelectAll}
                      disabled={filtered.length === 0}
                    />
                    {sortTh('단체명', 'name')}
                    {sortTh('날짜', 'date')}
                    {sortTh('사업', 'category')}
                    {sortTh('인원수', 'headCount', 'right')}
                    {sortTh('회차', 'session')}
                    {sortTh('유료/무료', 'paid')}
                    <th className="px-3 py-2 font-medium w-16"></th>
                  </tr>
                ) : typeFilter === 'STAFF' ? (
                  <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                    <SelectAllHeaderCell
                      allSelected={allSelected}
                      someSelected={selectedIds.length > 0}
                      onToggle={toggleSelectAll}
                      disabled={filtered.length === 0}
                    />
                    {sortTh('직원명', 'name')}
                    {sortTh('날짜', 'date')}
                    {sortTh('사업', 'category')}
                    {sortTh('회차', 'session')}
                    <th className="px-3 py-2 font-medium w-16"></th>
                  </tr>
                ) : (
                  <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                    <SelectAllHeaderCell
                      allSelected={allSelected}
                      someSelected={selectedIds.length > 0}
                      onToggle={toggleSelectAll}
                      disabled={filtered.length === 0}
                    />
                    {sortTh('이름', 'name')}
                    {sortTh('성별', 'gender')}
                    {sortTh('나이', 'age')}
                    {sortTh('날짜', 'date')}
                    {sortTh('사업', 'category')}
                    {sortTh('회차', 'session')}
                    {sortTh('유료/무료', 'paid')}
                    <th className="px-3 py-2 font-medium w-16"></th>
                  </tr>
                )}
              </thead>
              <tbody>
                {(() => {
                  // 체크박스 열이 하나 더 있으므로 빈 상태 안내의 colSpan도 함께 늘린다.
                  const colSpan =
                    typeFilter === 'AGGREGATE' ? 11
                    : typeFilter === 'PARTNER' ? 8
                    : typeFilter === 'STAFF' ? 6
                    : 9;
                  if (loadingRecs) {
                    return (
                      <tr>
                        <td colSpan={colSpan} className="px-3 py-8 text-center text-sm text-surface-500">
                          불러오는 중...
                        </td>
                      </tr>
                    );
                  }
                  if (filtered.length === 0) {
                    return (
                      <tr>
                        <td colSpan={colSpan} className="px-3 py-8 text-center text-sm text-surface-500">
                          {search.trim()
                            ? '검색 결과가 없습니다.'
                            : unsetPaidOnly
                            ? '이 조건에는 유료/무료를 지정하지 않은 실적이 없습니다.'
                            : '조건에 맞는 실적이 없습니다. 우상단 [+ 실적 입력]으로 추가하세요.'}
                        </td>
                      </tr>
                    );
                  }
                  return filtered.map((r) => {
                    const rowProps = {
                      record: r,
                      onDelete: () => handleRowDelete(r.id),
                      onClick: () => selectRecord(r),
                      selected: isSelected(r.id),
                      checked: selectedIdSet.has(r.id),
                      onToggleSelect: () => toggleSelect(r.id),
                    };
                    if (typeFilter === 'AGGREGATE') return <AggregateRow key={r.id} {...rowProps} />;
                    if (typeFilter === 'PARTNER') return <PartnerRow key={r.id} {...rowProps} />;
                    if (typeFilter === 'STAFF') return <StaffRow key={r.id} {...rowProps} />;
                    return <RecordRow key={r.id} {...rowProps} />;
                  });
                })()}
              </tbody>
            </table>
          </div>
        </div>

        {/* 우측 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          {panel.type === 'create' ? (
            <RecordCreatePanel
              // 누를 때마다 새로 연다 — 필터를 바꾼 뒤 다시 누르면 새 사업으로 열린다.
              // 필터만 바꿔서는 다시 열지 않는다(입력하던 내용이 지워지지 않게).
              key={panel.seq}
              categories={categories}
              initialCategoryId={categoryFilter}
              onClose={closePanel}
              onSaved={(shouldClose) => {
                fetchRecords();
                if (shouldClose !== false) closePanel();
              }}
            />
          ) : panel.type === 'view' ? (
            <RecordDetailPanel
              record={panel.record}
              categories={categories}
              onClose={closePanel}
              onDelete={handleRowDelete}
              onUpdated={handleUpdated}
            />
          ) : (
            <div className="border border-dashed border-surface-300 dark:border-surface-700 rounded-lg p-8 text-center min-h-[400px] flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center mb-3">
                <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
              </div>
              <p className="text-sm font-medium text-surface-700 dark:text-surface-300">실적 정보</p>
              <p className="text-xs text-surface-500 mt-1">
                왼쪽 목록에서 실적을 선택하면<br />상세 정보가 표시됩니다.
              </p>
              <button
                onClick={openCreate}
                className="mt-4 px-4 py-2 bg-primary-600 hover:bg-primary-700 text-white text-sm font-medium rounded"
              >
                + 실적 입력
              </button>
            </div>
          )}
        </aside>
      </div>

      <RecordBulkUploadModal
        open={showUpload}
        onClose={() => setShowUpload(false)}
        categories={categories}
        onCompleted={() => { void fetchRecords(); }}
      />

      <RecordBulkRegisterModal
        open={showBulkRegister}
        onClose={() => setShowBulkRegister(false)}
        categories={categories}
        onCompleted={() => { void fetchRecords(); }}
      />

      <RecordBulkEditModal
        open={showBulkEdit}
        records={selectedRecords}
        submitting={bulkUpdating}
        onClose={() => setShowBulkEdit(false)}
        onSubmit={(patch) => {
          void handleBulkUpdate(patch).then((result) => {
            if (!result || result.updated === 0) return;
            setShowBulkEdit(false);
            // 상세 패널이 방금 바뀐 실적을 보고 있으면 값이 어긋난다 — 닫는다.
            if (
              panel.type === 'view' &&
              selectedIdSet.has(panel.record.id) &&
              !result.skipped.some((x) => x.id === panel.record.id)
            ) {
              setPanel({ type: 'empty' });
            }
          });
        }}
      />
    </div>
  );
}
