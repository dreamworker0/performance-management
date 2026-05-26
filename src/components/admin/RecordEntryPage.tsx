import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useConfirm } from '../../hooks/useConfirm';
import { getCategories } from '../../lib/api/categories';
import { getClients } from '../../lib/api/clients';
import { getPartners } from '../../lib/api/partners';
import { getUsers } from '../../lib/api/users';
import {
  createPerformanceRecord,
  createBulkRecords,
  deletePerformanceRecord,
  getEnrollments,
  getPerformanceRecords,
} from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Partner } from '../../types/partner';
import type {
  RecordType,
  Enrollment,
  PerformanceRecord,
} from '../../types/performance';
import { RECORD_TYPE_LABEL, RECORD_TYPE_DESC } from '../../types/performance';
import RecordBulkUploadModal from './RecordBulkUploadModal';

const TYPES: RecordType[] = ['INDIVIDUAL', 'ATTENDANCE', 'AGGREGATE', 'PARTNER', 'STAFF'];

// 이번 달의 1일·말일을 YYYY-MM-DD로 반환
function defaultRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const from = new Date(y, m, 1).toISOString().slice(0, 10);
  const to = new Date(y, m + 1, 0).toISOString().slice(0, 10);
  return { from, to };
}

export default function RecordEntryPage() {
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [loadingCats, setLoadingCats] = useState(true);
  const [loadingRecs, setLoadingRecs] = useState(true);

  const [{ from, to }, setRange] = useState(defaultRange());
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<RecordType | ''>('');
  const [search, setSearch] = useState('');

  const [showUpload, setShowUpload] = useState(false);
  const [showEntry, setShowEntry] = useState(false);

  useEffect(() => {
    setLoadingCats(true);
    getCategories()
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

  return (
    <div className="p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">
            실적 입력
          </h1>
          <span className="text-xs px-2 py-0.5 rounded-full bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
            {filtered.length}건
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowUpload(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="엑셀(.xlsx)로 집계형 실적 일괄 업로드"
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
            onClick={() => navigate('/admin/bulk-records')}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-900 dark:text-surface-100 text-sm font-medium rounded border border-surface-300 dark:border-surface-600"
            title="시트처럼 여러 행을 한 번에 입력"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            일괄 등록
          </button>
          <button
            onClick={() => setShowEntry(true)}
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
            value={from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            className="px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">종료일</p>
          <input
            type="date"
            value={to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            className="px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </div>
        <div className="flex-1 min-w-[200px]">
          <p className="text-xs text-surface-500 mb-1">사업</p>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            disabled={loadingCats}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="">전체 사업</option>
            {categoryOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <p className="text-xs text-surface-500 mb-1">유형</p>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as RecordType | '')}
            className="px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="">전체</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {RECORD_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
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
      </div>

      {/* 데이터 테이블 */}
      <div className="border border-surface-200 dark:border-surface-700 rounded-lg overflow-hidden bg-white dark:bg-surface-900">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-50 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700">
              <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                <th className="px-3 py-2 font-medium">이름</th>
                <th className="px-3 py-2 font-medium">성별</th>
                <th className="px-3 py-2 font-medium">나이</th>
                <th className="px-3 py-2 font-medium">사업날짜</th>
                <th className="px-3 py-2 font-medium">사업세부분류</th>
                <th className="px-3 py-2 font-medium">회차</th>
                <th className="px-3 py-2 font-medium">유료/무료</th>
                <th className="px-3 py-2 font-medium">내용</th>
                <th className="px-3 py-2 font-medium w-12"></th>
              </tr>
            </thead>
            <tbody>
              {loadingRecs ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-3 py-8 text-center text-sm text-surface-500"
                  >
                    불러오는 중...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-3 py-8 text-center text-sm text-surface-500"
                  >
                    {records.length === 0
                      ? '조건에 맞는 실적이 없습니다. 우상단 [+ 실적 입력]으로 추가하세요.'
                      : '검색 결과가 없습니다.'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <RecordRow key={r.id} record={r} onDelete={() => handleDelete(r.id)} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <RecordBulkUploadModal
        open={showUpload}
        onClose={() => setShowUpload(false)}
        categories={categories}
      />

      {showEntry && (
        <RecordEntryModal
          categories={categories}
          onClose={() => setShowEntry(false)}
          onSaved={fetchRecords}
        />
      )}
    </div>
  );
}

// ── 데이터 테이블 행 ──────────────────────────────────────────────
function RecordRow({
  record,
  onDelete,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
}) {
  // 이름: 이용자/직원/단체 우선순위로 표시. 집계는 (집계).
  let name: string;
  let nameSub: string | null = null;
  if (record.client) {
    name = record.client.name;
    nameSub = record.client.clientNumber;
  } else if (record.participant) {
    name = record.participant.name;
    nameSub = '직원';
  } else if (record.partner) {
    name = record.partner.name;
    const head = record.headCount ? `${record.headCount}명` : null;
    nameSub = head ? `단체 · ${head}` : '단체';
  } else {
    name = '(집계)';
  }

  const gender = record.client?.profile?.gender
    ? (GENDER_LABEL[record.client.profile.gender as keyof typeof GENDER_LABEL] ?? '-')
    : '-';
  const age = record.client?.profile?.birthDate
    ? computeAge(record.client.profile.birthDate)
    : null;

  const isPaidLabel =
    record.isPaid === true ? '유료' : record.isPaid === false ? '무료' : '-';
  const isPaidClass =
    record.isPaid === true
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      : record.isPaid === false
        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
        : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400';

  let noteText = record.note ?? '';
  if (record.recordType === 'AGGREGATE' && !noteText) {
    const fm = record.freeMaleCount ?? 0;
    const ff = record.freeFemaleCount ?? 0;
    const pm = record.paidMaleCount ?? 0;
    const pf = record.paidFemaleCount ?? 0;
    noteText = `무료 남${fm}·여${ff} / 유료 남${pm}·여${pf}`;
  }

  return (
    <tr className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/40">
      <td className="px-3 py-2">
        <div className="text-surface-900 dark:text-surface-100">{name}</div>
        {nameSub && (
          <div className="text-xs text-surface-500 font-mono">{nameSub}</div>
        )}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">{gender}</td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {age ?? '-'}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.date.slice(0, 10)}
      </td>
      <td className="px-3 py-2">
        <div className="text-surface-900 dark:text-surface-100">
          {record.category?.name ?? '-'}
        </div>
        {record.category?.path && (
          <div className="text-xs text-surface-500 truncate max-w-[280px]">
            {record.category.path}
          </div>
        )}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.session}
      </td>
      <td className="px-3 py-2">
        <span className={`text-xs px-1.5 py-0.5 rounded ${isPaidClass}`}>
          {isPaidLabel}
        </span>
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        <div className="max-w-[320px] truncate" title={noteText}>
          {noteText || '-'}
        </div>
      </td>
      <td className="px-3 py-2">
        <button
          onClick={onDelete}
          className="text-xs text-rose-600 hover:text-rose-700 dark:text-rose-400 dark:hover:text-rose-300"
          title="삭제"
        >
          삭제
        </button>
      </td>
    </tr>
  );
}

// ── 실적 입력 모달 ───────────────────────────────────────────────
// 통합 검색: 사업과 이용자를 한 검색창에서 동시에 찾는다.
// - 사업 선택 → 기존 5가지 유형 패널
// - 이용자 선택 → 사업 선택 단계 → INDIVIDUAL 입력 폼(이용자 prefill)
function RecordEntryModal({
  categories,
  onClose,
  onSaved,
}: {
  categories: CategoryNode[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [selectedClient, setSelectedClient] = useState<ClientListItem | null>(null);

  // 이용자 검색 (디바운스 250ms, 상위 20명)
  const [clientResults, setClientResults] = useState<ClientListItem[]>([]);
  const [searchingClients, setSearchingClients] = useState(false);
  useEffect(() => {
    if (selectedCategoryId || selectedClient) return;
    const q = search.trim();
    if (!q) {
      setClientResults([]);
      setSearchingClients(false);
      return;
    }
    setSearchingClients(true);
    const t = setTimeout(() => {
      getClients({ status: 'active', search: q })
        .then((rows) => {
          if (Array.isArray(rows)) setClientResults(rows.slice(0, 20));
          else setClientResults([]);
        })
        .catch(() => setClientResults([]))
        .finally(() => setSearchingClients(false));
    }, 250);
    return () => clearTimeout(t);
  }, [search, selectedCategoryId, selectedClient]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  // 단계 결정
  // - search: 통합 검색 화면
  // - category-detail: 사업만 선택된 상태 → 유형 선택 패널
  // - client-pick-category: 이용자 선택, 사업 미선택 → 사업 선택 단계
  // - client-individual: 이용자+사업 선택 → INDIVIDUAL 폼(이용자 잠금)
  const stage: 'search' | 'category-detail' | 'client-pick-category' | 'client-individual' =
    selectedClient && selectedCategory
      ? 'client-individual'
      : selectedClient
        ? 'client-pick-category'
        : selectedCategory
          ? 'category-detail'
          : 'search';

  function back() {
    if (stage === 'category-detail') setSelectedCategoryId(null);
    else if (stage === 'client-individual') setSelectedCategoryId(null);
    else if (stage === 'client-pick-category') setSelectedClient(null);
  }

  const title =
    stage === 'search'
      ? '실적 입력'
      : stage === 'client-pick-category'
        ? '사업 선택'
        : '실적 입력';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white dark:bg-surface-900 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-4 py-3 border-b border-surface-200 dark:border-surface-700">
          <div className="flex items-center gap-2">
            {stage !== 'search' && (
              <button
                onClick={back}
                className="text-sm text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100"
                title="이전 단계"
              >
                ←
              </button>
            )}
            <h2 className="text-base font-semibold text-surface-900 dark:text-surface-100">
              {title}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 text-xl leading-none"
            title="닫기"
          >
            ×
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {stage === 'search' && (
            <UnifiedSearchView
              search={search}
              setSearch={setSearch}
              categories={filteredCategories}
              totalCategories={categories.length}
              clientResults={clientResults}
              searchingClients={searchingClients}
              onPickCategory={setSelectedCategoryId}
              onPickClient={setSelectedClient}
            />
          )}

          {stage === 'category-detail' && selectedCategory && (
            <RecordEntryPanel
              key={selectedCategory.id}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}

          {stage === 'client-pick-category' && selectedClient && (
            <ClientCategoryPickView
              client={selectedClient}
              categories={categories}
              onPick={setSelectedCategoryId}
            />
          )}

          {stage === 'client-individual' && selectedCategory && selectedClient && (
            <ClientIndividualPanel
              key={`${selectedClient.id}-${selectedCategory.id}`}
              client={selectedClient}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// 사업·이용자 통합 검색 뷰
function UnifiedSearchView({
  search,
  setSearch,
  categories,
  totalCategories,
  clientResults,
  searchingClients,
  onPickCategory,
  onPickClient,
}: {
  search: string;
  setSearch: (v: string) => void;
  categories: CategoryNode[];
  totalCategories: number;
  clientResults: ClientListItem[];
  searchingClients: boolean;
  onPickCategory: (id: string) => void;
  onPickClient: (c: ClientListItem) => void;
}) {
  const hasQuery = search.trim().length > 0;

  return (
    <div className="p-4 space-y-4">
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로 또는 이용자 이름·연락처로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />

      {/* 이용자 섹션 — 검색어가 있을 때만 노출 (전체 명단 노출 방지) */}
      {hasQuery && (
        <div>
          <p className="text-xs font-medium text-surface-500 mb-2 px-1">
            이용자 {searchingClients ? '검색 중...' : `(${clientResults.length}명)`}
          </p>
          {clientResults.length === 0 && !searchingClients ? (
            <p className="text-xs text-surface-400 px-1 py-2">
              일치하는 이용자가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {clientResults.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onPickClient(c)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-900/30 flex items-center justify-center text-sm text-sky-700 dark:text-sky-300 flex-shrink-0">
                      👤
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                        {c.name}
                        <span className="ml-2 text-xs text-surface-500 font-mono">
                          {c.clientNumber}
                        </span>
                      </p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {[
                          c.profile?.gender ? GENDER_LABEL[c.profile.gender] : null,
                          c.profile?.birthDate
                            ? `${computeAge(c.profile.birthDate)}세`
                            : null,
                          c.profile?.phone,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '프로필 정보 없음'}
                      </p>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 사업 섹션 */}
      <div>
        <p className="text-xs font-medium text-surface-500 mb-2 px-1">
          사업 ({categories.length}개)
        </p>
        {categories.length === 0 ? (
          <p className="text-sm text-surface-500 py-4 text-center">
            {totalCategories === 0 ? '활성 사업이 없습니다.' : '검색 결과가 없습니다.'}
          </p>
        ) : (
          <div className="space-y-2">
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => onPickCategory(c.id)}
                className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 flex-shrink-0">
                    {c.isInternal ? '👥' : '📋'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                      {c.name}
                    </p>
                    <p className="text-xs text-surface-500 mt-0.5 truncate">{c.path}</p>
                  </div>
                  {c.isInternal && (
                    <span className="text-xs px-2 py-0.5 rounded-full flex-shrink-0 bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                      직원
                    </span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// 이용자가 먼저 선택된 상태에서 사업을 고르는 단계.
// 직원 전용 사업은 INDIVIDUAL 대상이 아니므로 숨긴다.
function ClientCategoryPickView({
  client,
  categories,
  onPick,
}: {
  client: ClientListItem;
  categories: CategoryNode[];
  onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => {
    const list = categories.filter((c) => !c.isInternal);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  return (
    <div className="p-4 space-y-3">
      <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 이용자</p>
        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100">
          {client.name}
          <span className="ml-2 text-xs text-surface-500 font-mono">
            {client.clientNumber}
          </span>
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
      />
      <div className="space-y-2">
        {filtered.length === 0 ? (
          <p className="text-sm text-surface-500 py-4 text-center">
            검색 결과가 없습니다.
          </p>
        ) : (
          filtered.map((c) => (
            <button
              key={c.id}
              onClick={() => onPick(c.id)}
              className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-sm text-primary-700 dark:text-primary-300 flex-shrink-0">
                  📋
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                    {c.name}
                  </p>
                  <p className="text-xs text-surface-500 mt-0.5 truncate">{c.path}</p>
                </div>
              </div>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

// 이용자+사업이 모두 선택된 상태의 INDIVIDUAL 전용 입력 패널.
// 유형 선택 단계는 생략 — 이용자 컨텍스트에선 INDIVIDUAL만 의미가 있다.
function ClientIndividualPanel({
  client,
  category,
  onSaved,
}: {
  client: ClientListItem;
  category: CategoryNode;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);

  return (
    <div className="p-4 space-y-5">
      {/* 사업·이용자 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800">
          <p className="text-xs text-surface-500 mb-0.5">이용자</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {client.name}
            <span className="ml-1.5 text-xs text-surface-500 font-mono">
              {client.clientNumber}
            </span>
          </p>
        </div>
      </div>

      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <Section title="개별 실적 입력">
        <IndividualForm
          categoryId={category.id}
          date={date}
          session={session}
          onSaved={onSaved}
          lockedClient={client}
        />
      </Section>
    </div>
  );
}

// ── 입력 패널 (모달 내부) ────────────────────────────────────────
function RecordEntryPanel({
  category,
  onSaved,
}: {
  category: CategoryNode;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);
  const [recordType, setRecordType] = useState<RecordType>('INDIVIDUAL');

  function isTypeDisabled(t: RecordType): boolean {
    if (t === 'STAFF') return !category.isInternal;
    return false;
  }

  return (
    <div className="p-4 space-y-5">
      {/* 사업 헤더 */}
      <div className="flex flex-col items-center text-center">
        <div className="w-16 h-16 rounded-full bg-primary-100 dark:bg-primary-900/30 flex items-center justify-center text-2xl">
          {category.isInternal ? '👥' : '📋'}
        </div>
        <p className="text-base font-semibold text-surface-900 dark:text-surface-100 mt-2">
          {category.name}
        </p>
        <p className="text-xs text-surface-500 mt-0.5 break-all">{category.path}</p>
        {category.isInternal && (
          <span className="mt-2 text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
            직원 사업
          </span>
        )}
      </div>

      {/* 입력 옵션 */}
      <Section title="입력 옵션">
        <div className="grid grid-cols-2 gap-3">
          <EditField label="날짜">
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
          <EditField label="회차">
            <input
              type="number"
              min={1}
              value={session}
              onChange={(e) => setSession(Math.max(1, Number(e.target.value)))}
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      {/* 실적 유형 */}
      <Section title="실적 유형">
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => {
            const disabled = isTypeDisabled(t);
            const active = recordType === t;
            return (
              <button
                key={t}
                disabled={disabled}
                onClick={() => setRecordType(t)}
                className={`p-2 text-xs rounded border text-left ${
                  active
                    ? 'border-primary-500 bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                    : disabled
                      ? 'border-surface-200 dark:border-surface-700 text-surface-400 cursor-not-allowed'
                      : 'border-surface-300 dark:border-surface-600 hover:border-primary-300 text-surface-700 dark:text-surface-300'
                }`}
                title={disabled ? '이 사업은 STAFF 유형을 지원하지 않습니다' : ''}
              >
                <div className="font-semibold">{RECORD_TYPE_LABEL[t]}</div>
                <div className="text-[10px] text-surface-500 mt-0.5 leading-tight">
                  {RECORD_TYPE_DESC[t]}
                </div>
              </button>
            );
          })}
        </div>
      </Section>

      {/* 입력 폼 */}
      <Section title={`${RECORD_TYPE_LABEL[recordType]} 입력`}>
        {recordType === 'INDIVIDUAL' && (
          <IndividualForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'ATTENDANCE' && (
          <AttendanceForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'AGGREGATE' && (
          <AggregateForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'PARTNER' && (
          <PartnerForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
        {recordType === 'STAFF' && (
          <StaffForm categoryId={category.id} date={date} session={session} onSaved={onSaved} />
        )}
      </Section>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 mb-2">
        {title}
      </p>
      {children}
    </div>
  );
}

function EditField({
  label,
  children,
  colSpan,
}: {
  label: string;
  children: React.ReactNode;
  colSpan?: boolean;
}) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <p className="text-xs text-surface-500 mb-1">{label}</p>
      {children}
    </div>
  );
}

// ── INDIVIDUAL ───────────────────────────────────────────────────
// lockedClient가 주어지면 이용자 선택 UI 대신 readonly 표시. 통합 검색에서
// 이용자를 먼저 골랐을 때 사용한다.
function IndividualForm({
  categoryId,
  date,
  session,
  onSaved,
  lockedClient,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: () => void;
  lockedClient?: ClientListItem;
}) {
  const [clients, setClients] = useState<ClientListItem[]>([]);
  const [clientId, setClientId] = useState(lockedClient?.id ?? '');
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (lockedClient) return;
    getClients({ status: 'active' })
      .then(setClients)
      .catch(() => toast.error('이용자 목록을 불러오지 못했습니다.'));
  }, [lockedClient]);

  async function submit() {
    if (!clientId) {
      toast.error('이용자를 선택해주세요.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'INDIVIDUAL',
        categoryId,
        date,
        session,
        clientId,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success('등록되었습니다.');
      if (!lockedClient) setClientId('');
      setNote('');
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      {!lockedClient && (
        <EditField label="이용자" colSpan>
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="">선택...</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.clientNumber})
              </option>
            ))}
          </select>
        </EditField>
      )}
      <EditField label="유료/무료">
        <select
          value={isPaid}
          onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="null">무관</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
      <EditField label="메모">
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <div className="col-span-2">
        <button
          onClick={submit}
          disabled={saving}
          className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
        >
          {saving ? '등록 중...' : '등록'}
        </button>
      </div>
    </div>
  );
}

// ── ATTENDANCE ───────────────────────────────────────────────────
function AttendanceForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: () => void;
}) {
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    setChecked(new Set());
    getEnrollments(categoryId)
      .then(setEnrollments)
      .catch(() => toast.error('명단을 불러오지 못했습니다.'))
      .finally(() => setLoading(false));
  }, [categoryId]);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (checked.size === 0) {
      toast.error('체크된 이용자가 없습니다.');
      return;
    }
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'ATTENDANCE',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((clientId) => ({
          clientId,
          isPaid: enrollments.find((e) => e.clientId === clientId)?.defaultIsPaid ?? null,
        })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <p className="text-sm text-surface-500">불러오는 중...</p>;
  if (enrollments.length === 0) {
    return (
      <div className="text-center py-6">
        <p className="text-sm text-surface-600 dark:text-surface-400 mb-2">
          이 사업에 등록된 명단이 없습니다.
        </p>
        <a
          href={`/admin/enrollments?categoryId=${categoryId}`}
          className="text-sm text-primary-600 underline"
        >
          명단 관리에서 이용자를 먼저 등록하세요 →
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          명단 {enrollments.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(enrollments.map((e) => e.clientId)))}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 선택
          </button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 해제
          </button>
        </div>
      </div>
      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {enrollments.map((e) => (
          <label
            key={e.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(e.clientId)}
              onChange={() => toggle(e.clientId)}
            />
            <span className="text-sm text-surface-900 dark:text-surface-100 flex-1 truncate">
              {e.client.name}
            </span>
            <span className="text-xs text-surface-500 font-mono">{e.client.clientNumber}</span>
            {e.defaultIsPaid !== null && (
              <span
                className={`text-xs px-1.5 py-0.5 rounded ${
                  e.defaultIsPaid
                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
                    : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
                }`}
              >
                {e.defaultIsPaid ? '유료' : '무료'}
              </span>
            )}
          </label>
        ))}
      </div>
      <button
        onClick={submit}
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 출석 일괄 등록`}
      </button>
    </div>
  );
}

// ── AGGREGATE ────────────────────────────────────────────────────
function AggregateForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: () => void;
}) {
  const [freeMale, setFreeMale] = useState(0);
  const [freeFemale, setFreeFemale] = useState(0);
  const [paidMale, setPaidMale] = useState(0);
  const [paidFemale, setPaidFemale] = useState(0);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const total = freeMale + freeFemale + paidMale + paidFemale;

  async function submit() {
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'AGGREGATE',
        categoryId,
        date,
        session,
        freeMaleCount: freeMale,
        freeFemaleCount: freeFemale,
        paidMaleCount: paidMale,
        paidFemaleCount: paidFemale,
        note: note || null,
      });
      toast.success(`등록되었습니다. (연인원 ${total}명)`);
      setFreeMale(0);
      setFreeFemale(0);
      setPaidMale(0);
      setPaidFemale(0);
      setNote('');
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        캠페인·후원 등 개별 식별이 어려운 사업. 같은 (사업, 날짜)에 여러 행 입력 가능 — 행 수가 진행 회수입니다.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <EditField label="무료 남">
          <input
            type="number"
            min={0}
            value={freeMale}
            onChange={(e) => setFreeMale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="무료 여">
          <input
            type="number"
            min={0}
            value={freeFemale}
            onChange={(e) => setFreeFemale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 남">
          <input
            type="number"
            min={0}
            value={paidMale}
            onChange={(e) => setPaidMale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="유료 여">
          <input
            type="number"
            min={0}
            value={paidFemale}
            onChange={(e) => setPaidFemale(Math.max(0, Number(e.target.value)))}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
        <EditField label="메모" colSpan>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={2}
            className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </EditField>
      </div>
      <div className="text-sm text-surface-700 dark:text-surface-300">
        합계: <strong>{total}명</strong>
      </div>
      <button
        onClick={submit}
        disabled={saving}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : '등록'}
      </button>
    </div>
  );
}

// ── PARTNER ──────────────────────────────────────────────────────
function PartnerForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: () => void;
}) {
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerId, setPartnerId] = useState('');
  const [headCount, setHeadCount] = useState(1);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getPartners({ isActive: true })
      .then(setPartners)
      .catch(() => toast.error('단체 목록을 불러오지 못했습니다.'));
  }, []);

  async function submit() {
    if (!partnerId) {
      toast.error('단체를 선택해주세요.');
      return;
    }
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId,
        date,
        session,
        partnerId,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      setPartnerId('');
      setHeadCount(1);
      setNote('');
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-3">
      <EditField label="단체" colSpan>
        <select
          value={partnerId}
          onChange={(e) => setPartnerId(e.target.value)}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="">선택...</option>
          {partners.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.partnerType.name})
            </option>
          ))}
        </select>
      </EditField>
      <EditField label="참여 인원수">
        <input
          type="number"
          min={1}
          value={headCount}
          onChange={(e) => setHeadCount(Math.max(1, Number(e.target.value)))}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <EditField label="유료/무료">
        <select
          value={isPaid}
          onChange={(e) => setIsPaid(e.target.value as 'null' | 'true' | 'false')}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        >
          <option value="null">무관</option>
          <option value="false">무료</option>
          <option value="true">유료</option>
        </select>
      </EditField>
      <EditField label="활동 내용" colSpan>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={2}
          className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
        />
      </EditField>
      <div className="col-span-2">
        <button
          onClick={submit}
          disabled={saving}
          className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
        >
          {saving ? '등록 중...' : '등록'}
        </button>
      </div>
    </div>
  );
}

// ── STAFF ────────────────────────────────────────────────────────
function StaffForm({
  categoryId,
  date,
  session,
  onSaved,
}: {
  categoryId: string;
  date: string;
  session: number;
  onSaved: () => void;
}) {
  const [users, setUsers] = useState<Array<{ id: string; name: string; email: string }>>([]);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getUsers()
      .then((rows) => setUsers(rows.filter((u) => u.organizationId)))
      .catch(() => toast.error('직원 목록을 불러오지 못했습니다.'));
    setChecked(new Set());
  }, [categoryId]);

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit() {
    if (checked.size === 0) {
      toast.error('체크된 직원이 없습니다.');
      return;
    }
    setSaving(true);
    try {
      const result = await createBulkRecords({
        recordType: 'STAFF',
        categoryId,
        date,
        session,
        entries: Array.from(checked).map((participantUserId) => ({ participantUserId })),
      });
      toast.success(`${result.added}건 등록 (중복 ${result.requested - result.added}건 제외)`);
      setChecked(new Set());
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-surface-500">
        직원 대상 사업(isInternal=true leaf)에만 입력 가능. 이용자 사업과 격리됩니다.
      </p>
      <div className="flex items-center justify-between">
        <p className="text-xs text-surface-600 dark:text-surface-400">
          직원 {users.length}명 · 체크 {checked.size}명
        </p>
        <div className="flex gap-1">
          <button
            onClick={() => setChecked(new Set(users.map((u) => u.id)))}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 선택
          </button>
          <button
            onClick={() => setChecked(new Set())}
            className="text-xs px-2 py-1 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded border border-surface-300 dark:border-surface-600"
          >
            전체 해제
          </button>
        </div>
      </div>
      <div className="border border-surface-200 dark:border-surface-700 rounded max-h-72 overflow-y-auto">
        {users.map((u) => (
          <label
            key={u.id}
            className="flex items-center gap-2 px-3 py-2 hover:bg-surface-50 dark:hover:bg-surface-800/50 cursor-pointer border-b border-surface-100 dark:border-surface-700 last:border-0"
          >
            <input
              type="checkbox"
              checked={checked.has(u.id)}
              onChange={() => toggle(u.id)}
            />
            <span className="text-sm text-surface-900 dark:text-surface-100 flex-1 truncate">
              {u.name}
            </span>
            <span className="text-xs text-surface-500 truncate max-w-[140px]">{u.email}</span>
          </label>
        ))}
      </div>
      <button
        onClick={submit}
        disabled={saving || checked.size === 0}
        className="w-full px-3 py-2 text-sm font-medium rounded bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white"
      >
        {saving ? '등록 중...' : `${checked.size}명 등록`}
      </button>
    </div>
  );
}
