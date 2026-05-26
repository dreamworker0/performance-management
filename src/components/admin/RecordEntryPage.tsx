import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useConfirm } from '../../hooks/useConfirm';
import { useOfflineQueue } from '../../hooks/useOfflineQueue';
import { getCategories } from '../../lib/api/categories';
import { getClients } from '../../lib/api/clients';
import { getPartners } from '../../lib/api/partners';
import {
  deletePerformanceRecord,
  getPerformanceRecords,
  createPerformanceRecord,
} from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { ClientListItem } from '../../types/client';
import { GENDER_LABEL, computeAge } from '../../types/client';
import type { Partner } from '../../types/partner';
import type {
  RecordType,
  PerformanceRecord,
} from '../../types/performance';
import { RECORD_TYPE_LABEL, RECORD_TYPE_DESC } from '../../types/performance';
import RecordBulkUploadModal from './RecordBulkUploadModal';
import {
  Section,
  EditField,
  IndividualForm,
  AttendanceForm,
  AggregateForm,
  PartnerForm,
  StaffForm,
} from './RecordEntryForms';

const TABS: Array<{ type: RecordType | ''; label: string }> = [
  { type: '', label: '전체' },
  { type: 'INDIVIDUAL', label: '개별' },
  { type: 'ATTENDANCE', label: '출석' },
  { type: 'AGGREGATE', label: '집계' },
  { type: 'PARTNER', label: '단체' },
  { type: 'STAFF', label: '직원' },
];

// 실적 입력 모달 내 유형 선택용 (RecordType만)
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

      {/* 유형 탭 */}
      <div className="flex items-center gap-0 border-b border-surface-200 dark:border-surface-700 overflow-x-auto">
        {TABS.map(({ type, label }) => {
          const count = type
            ? records.filter((r) => r.recordType === type).length
            : records.length;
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

      {/* 데이터 테이블 */}
      <div className="border border-surface-200 dark:border-surface-700 rounded-lg overflow-hidden bg-white dark:bg-surface-900">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-50 dark:bg-surface-800 border-b border-surface-200 dark:border-surface-700">
              {typeFilter === 'AGGREGATE' ? (
                <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                  <th className="px-3 py-2 font-medium">날짜</th>
                  <th className="px-3 py-2 font-medium">사업</th>
                  <th className="px-3 py-2 font-medium text-right">무료(남)</th>
                  <th className="px-3 py-2 font-medium text-right">무료(여)</th>
                  <th className="px-3 py-2 font-medium text-right">유료(남)</th>
                  <th className="px-3 py-2 font-medium text-right">유료(여)</th>
                  <th className="px-3 py-2 font-medium text-right">합계</th>
                  <th className="px-3 py-2 font-medium">회차</th>
                  <th className="px-3 py-2 font-medium w-16"></th>
                </tr>
              ) : typeFilter === 'PARTNER' ? (
                <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                  <th className="px-3 py-2 font-medium">단체명</th>
                  <th className="px-3 py-2 font-medium">날짜</th>
                  <th className="px-3 py-2 font-medium">사업</th>
                  <th className="px-3 py-2 font-medium text-right">인원수</th>
                  <th className="px-3 py-2 font-medium">회차</th>
                  <th className="px-3 py-2 font-medium">유료/무료</th>
                  <th className="px-3 py-2 font-medium w-16"></th>
                </tr>
              ) : typeFilter === 'STAFF' ? (
                <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                  <th className="px-3 py-2 font-medium">직원명</th>
                  <th className="px-3 py-2 font-medium">날짜</th>
                  <th className="px-3 py-2 font-medium">사업</th>
                  <th className="px-3 py-2 font-medium">회차</th>
                  <th className="px-3 py-2 font-medium w-16"></th>
                </tr>
              ) : (
                <tr className="text-left text-xs text-surface-600 dark:text-surface-400">
                  <th className="px-3 py-2 font-medium">이름</th>
                  <th className="px-3 py-2 font-medium">성별</th>
                  <th className="px-3 py-2 font-medium">나이</th>
                  <th className="px-3 py-2 font-medium">날짜</th>
                  <th className="px-3 py-2 font-medium">사업</th>
                  <th className="px-3 py-2 font-medium">회차</th>
                  <th className="px-3 py-2 font-medium">유료/무료</th>
                  <th className="px-3 py-2 font-medium w-16"></th>
                </tr>
              )}
            </thead>
            <tbody>
              {(() => {
                const colSpan =
                  typeFilter === 'AGGREGATE' ? 9
                  : typeFilter === 'PARTNER' ? 7
                  : typeFilter === 'STAFF' ? 5
                  : 8;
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
                        {records.length === 0
                          ? '조건에 맞는 실적이 없습니다. 우상단 [+ 실적 입력]으로 추가하세요.'
                          : '검색 결과가 없습니다.'}
                      </td>
                    </tr>
                  );
                }
                return filtered.map((r) => {
                  if (typeFilter === 'AGGREGATE') {
                    return <AggregateRow key={r.id} record={r} onDelete={() => handleDelete(r.id)} />;
                  }
                  if (typeFilter === 'PARTNER') {
                    return <PartnerRow key={r.id} record={r} onDelete={() => handleDelete(r.id)} />;
                  }
                  if (typeFilter === 'STAFF') {
                    return <StaffRow key={r.id} record={r} onDelete={() => handleDelete(r.id)} />;
                  }
                  return <RecordRow key={r.id} record={r} onDelete={() => handleDelete(r.id)} />;
                });
              })()}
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
          onSaved={(shouldClose) => {
            fetchRecords();
            if (shouldClose !== false) {
              setShowEntry(false);
            }
          }}
        />
      )}
    </div>
  );
}

// ── 공통 삭제 버튼 ───────────────────────────────────────────────
function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return (
    <button
      onClick={onDelete}
      className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 font-medium rounded bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/20 dark:text-red-300 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap"
      title="삭제"
    >
      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
        />
      </svg>
      삭제
    </button>
  );
}

// ── 전체/개별/출석 탭 행 ─────────────────────────────────────────
function RecordRow({
  record,
  onDelete,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
}) {
  // 이름: 이용자/직원/단체 우선순위로 표시. 집계는 유형 뱃지로 표시.
  let name: string;
  let nameSub: string | null = null;
  const isAggregate = record.recordType === 'AGGREGATE';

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
    name = '';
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

  return (
    <tr className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/40">
      <td className="px-3 py-2">
        {isAggregate ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 font-medium">
              집계
            </span>
            <span className="text-xs text-surface-500">
              {(() => {
                const fm = record.freeMaleCount ?? 0;
                const ff = record.freeFemaleCount ?? 0;
                const pm = record.paidMaleCount ?? 0;
                const pf = record.paidFemaleCount ?? 0;
                return `무료 ${fm + ff} · 유료 ${pm + pf}`;
              })()}
            </span>
          </div>
        ) : (
          <>
            <div className="text-surface-900 dark:text-surface-100">{name}</div>
            {nameSub && (
              <div className="text-xs text-surface-500 font-mono">{nameSub}</div>
            )}
          </>
        )}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {isAggregate ? '-' : gender}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {isAggregate ? '-' : (age ?? '-')}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.date.slice(0, 10)}
      </td>
      <td className="px-3 py-2">
        <div className="text-surface-900 dark:text-surface-100">
          {record.category?.name ?? '-'}
        </div>
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.session}
      </td>
      <td className="px-3 py-2">
        {isAggregate ? (
          <span className="text-xs text-surface-400">-</span>
        ) : (
          <span className={`text-xs px-1.5 py-0.5 rounded ${isPaidClass}`}>
            {isPaidLabel}
          </span>
        )}
      </td>
      <td className="px-3 py-2">
        <DeleteButton onDelete={onDelete} />
      </td>
    </tr>
  );
}

// ── 집계 탭 전용 행 ──────────────────────────────────────────────
function AggregateRow({
  record,
  onDelete,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
}) {
  const fm = record.freeMaleCount ?? 0;
  const ff = record.freeFemaleCount ?? 0;
  const pm = record.paidMaleCount ?? 0;
  const pf = record.paidFemaleCount ?? 0;
  const total = fm + ff + pm + pf;

  return (
    <tr className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/40">
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.date.slice(0, 10)}
      </td>
      <td className="px-3 py-2 text-surface-900 dark:text-surface-100">
        {record.category?.name ?? '-'}
      </td>
      <td className="px-3 py-2 text-right text-surface-700 dark:text-surface-300">{fm}</td>
      <td className="px-3 py-2 text-right text-surface-700 dark:text-surface-300">{ff}</td>
      <td className="px-3 py-2 text-right text-surface-700 dark:text-surface-300">{pm}</td>
      <td className="px-3 py-2 text-right text-surface-700 dark:text-surface-300">{pf}</td>
      <td className="px-3 py-2 text-right font-semibold text-surface-900 dark:text-surface-100">
        {total}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">{record.session}</td>
      <td className="px-3 py-2">
        <DeleteButton onDelete={onDelete} />
      </td>
    </tr>
  );
}

// ── 단체 탭 전용 행 ──────────────────────────────────────────────
function PartnerRow({
  record,
  onDelete,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
}) {
  const isPaidLabel =
    record.isPaid === true ? '유료' : record.isPaid === false ? '무료' : '-';
  const isPaidClass =
    record.isPaid === true
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      : record.isPaid === false
        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
        : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400';

  return (
    <tr className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/40">
      <td className="px-3 py-2">
        <div className="text-surface-900 dark:text-surface-100">
          {record.partner?.name ?? '-'}
        </div>
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.date.slice(0, 10)}
      </td>
      <td className="px-3 py-2 text-surface-900 dark:text-surface-100">
        {record.category?.name ?? '-'}
      </td>
      <td className="px-3 py-2 text-right text-surface-700 dark:text-surface-300">
        {record.headCount != null ? `${record.headCount}명` : '-'}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">{record.session}</td>
      <td className="px-3 py-2">
        <span className={`text-xs px-1.5 py-0.5 rounded ${isPaidClass}`}>
          {isPaidLabel}
        </span>
      </td>
      <td className="px-3 py-2">
        <DeleteButton onDelete={onDelete} />
      </td>
    </tr>
  );
}

// ── 직원 탭 전용 행 ──────────────────────────────────────────────
function StaffRow({
  record,
  onDelete,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
}) {
  return (
    <tr className="border-b border-surface-100 dark:border-surface-800 hover:bg-surface-50 dark:hover:bg-surface-800/40">
      <td className="px-3 py-2">
        <div className="text-surface-900 dark:text-surface-100">
          {record.participant?.name ?? '-'}
        </div>
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
        {record.date.slice(0, 10)}
      </td>
      <td className="px-3 py-2 text-surface-900 dark:text-surface-100">
        {record.category?.name ?? '-'}
      </td>
      <td className="px-3 py-2 text-surface-700 dark:text-surface-300">{record.session}</td>
      <td className="px-3 py-2">
        <DeleteButton onDelete={onDelete} />
      </td>
    </tr>
  );
}

// ── 실적 입력 모달 ───────────────────────────────────────────────
// 통합 검색: 사업과 이용자, 단체를 한 검색창에서 동시에 찾는다.
// - 사업 선택 → 기존 5가지 유형 패널
// - 이용자 선택 → 사업 선택 단계 → INDIVIDUAL 입력 폼(이용자 prefill)
// - 단체 선택 → 사업 선택 단계 → PARTNER 입력 폼(단체 prefill)
function RecordEntryModal({
  categories,
  onClose,
  onSaved,
}: {
  categories: CategoryNode[];
  onClose: () => void;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  
  // 이용자 다중 선택을 위한 상태 배열
  const [selectedClients, setSelectedClients] = useState<ClientListItem[]>([]);
  const [pickCategoryMode, setPickCategoryMode] = useState(false);

  // 단체 선택을 위한 상태
  const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);

  // 이용자 및 단체 검색 (디바운스 250ms, 상위 20명)
  const [clientResults, setClientResults] = useState<ClientListItem[]>([]);
  const [searchingClients, setSearchingClients] = useState(false);
  const [partnerResults, setPartnerResults] = useState<Partner[]>([]);
  const [searchingPartners, setSearchingPartners] = useState(false);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId],
  );

  // 단계 결정
  // - search: 통합 검색 화면
  // - category-detail: 사업만 선택된 상태 → 유형 선택 패널
  // - client-pick-category: 이용자 다중 선택 후 사업 미선택 → 사업 선택 단계
  // - client-individual: 이용자 다중 선택 + 사업 선택 → INDIVIDUAL 폼 (일괄 대입)
  // - partner-pick-category: 단체 선택 후 사업 미선택 → 단체용 사업 선택 단계
  // - partner-entry: 단체 선택 + 사업 선택 → 단체 전용 일괄 입력 폼
  const stage: 'search' | 'category-detail' | 'client-pick-category' | 'client-individual' | 'partner-pick-category' | 'partner-entry' =
    selectedPartner && selectedCategory
      ? 'partner-entry'
      : selectedPartner
        ? 'partner-pick-category'
        : selectedClients.length > 0 && selectedCategory
          ? 'client-individual'
          : selectedClients.length > 0 && pickCategoryMode
            ? 'client-pick-category'
            : selectedCategory
              ? 'category-detail'
              : 'search';
  
  useEffect(() => {
    // 통합 검색 첫 화면(stage === 'search')이 아닐 때는 검색을 건너뜀
    if (stage !== 'search') return;

    const q = search.trim();
    if (!q) {
      setClientResults([]);
      setPartnerResults([]);
      setSearchingClients(false);
      setSearchingPartners(false);
      return;
    }
    setSearchingClients(true);
    setSearchingPartners(true);
    const t = setTimeout(() => {
      // 이용자 검색
      getClients({ status: 'active', search: q })
        .then((rows) => {
          if (Array.isArray(rows)) setClientResults(rows.slice(0, 20));
          else setClientResults([]);
        })
        .catch(() => setClientResults([]))
        .finally(() => setSearchingClients(false));

      // 단체 검색
      getPartners({ isActive: true, search: q })
        .then((rows) => {
          if (Array.isArray(rows)) setPartnerResults(rows.slice(0, 20));
          else setPartnerResults([]);
        })
        .catch(() => setPartnerResults([]))
        .finally(() => setSearchingPartners(false));
    }, 250);
    return () => clearTimeout(t);
  }, [search, stage]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) => c.path.toLowerCase().includes(q) || c.name.toLowerCase().includes(q),
    );
  }, [categories, search]);

  function back() {
    if (stage === 'category-detail') setSelectedCategoryId(null);
    else if (stage === 'client-individual') setSelectedCategoryId(null);
    else if (stage === 'partner-entry') setSelectedCategoryId(null);
    else if (stage === 'partner-pick-category') setSelectedPartner(null);
    else if (stage === 'client-pick-category') {
      setSelectedClients([]);
      setPickCategoryMode(false);
    }
  }

  const title =
    stage === 'search'
      ? '실적 입력'
      : stage === 'client-pick-category' || stage === 'partner-pick-category'
        ? '사업 선택'
        : stage === 'client-individual'
          ? '실적 입력 (일괄)'
          : stage === 'partner-entry'
            ? '단체 실적 입력'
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
              partnerResults={partnerResults}
              searchingPartners={searchingPartners}
              onPickCategory={setSelectedCategoryId}
              onPickPartner={setSelectedPartner}
              selectedClients={selectedClients}
              onAddClient={(c) => {
                if (!selectedClients.some((sc) => sc.id === c.id)) {
                  setSelectedClients((prev) => [...prev, c]);
                }
                setSearch(''); // 추가 완료 시 검색어 초기화로 연속 추가 유도
              }}
              onRemoveClient={(id) => {
                setSelectedClients((prev) => prev.filter((sc) => sc.id !== id));
              }}
              onGoToPickCategory={() => setPickCategoryMode(true)}
            />
          )}

          {stage === 'category-detail' && selectedCategory && (
            <RecordEntryPanel
              key={selectedCategory.id}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}

          {stage === 'client-pick-category' && selectedClients.length > 0 && (
            <ClientCategoryPickView
              clients={selectedClients}
              categories={categories}
              onPick={setSelectedCategoryId}
            />
          )}

          {stage === 'client-individual' && selectedCategory && selectedClients.length > 0 && (
            <ClientIndividualPanel
              key={`${selectedClients.map((c) => c.id).join('-')}-${selectedCategory.id}`}
              clients={selectedClients}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}

          {stage === 'partner-pick-category' && selectedPartner && (
            <PartnerCategoryPickView
              partner={selectedPartner}
              categories={categories}
              onPick={setSelectedCategoryId}
            />
          )}

          {stage === 'partner-entry' && selectedCategory && selectedPartner && (
            <PartnerRecordPanel
              partner={selectedPartner}
              category={selectedCategory}
              onSaved={onSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// 사업·이용자·단체 통합 검색 뷰
function UnifiedSearchView({
  search,
  setSearch,
  categories,
  totalCategories,
  clientResults,
  searchingClients,
  partnerResults,
  searchingPartners,
  onPickCategory,
  onPickPartner,
  selectedClients,
  onAddClient,
  onRemoveClient,
  onGoToPickCategory,
}: {
  search: string;
  setSearch: (v: string) => void;
  categories: CategoryNode[];
  totalCategories: number;
  clientResults: ClientListItem[];
  searchingClients: boolean;
  partnerResults: Partner[];
  searchingPartners: boolean;
  onPickCategory: (id: string) => void;
  onPickPartner: (p: Partner) => void;
  selectedClients: ClientListItem[];
  onAddClient: (c: ClientListItem) => void;
  onRemoveClient: (id: string) => void;
  onGoToPickCategory: () => void;
}) {
  const hasQuery = search.trim().length > 0;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      // 검색 결과가 있고, 그 중 아직 선택되지 않은 첫 번째 이용자 찾기
      const firstAvailable = clientResults.find(
        (c) => !selectedClients.some((sc) => sc.id === c.id)
      );
      if (firstAvailable) {
        onAddClient(firstAvailable);
      }
    }
  };

  return (
    <div className="p-4 space-y-4">
      {/* 선택된 이용자 칩 리스트 */}
      {selectedClients.length > 0 && (
        <div className="px-3 py-2.5 rounded-lg bg-sky-50 dark:bg-sky-900/10 border border-sky-100 dark:border-sky-900/30 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-sky-700 dark:text-sky-400">
              담은 이용자 ({selectedClients.length}명)
            </span>
            <button
              onClick={onGoToPickCategory}
              className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-semibold rounded-full shadow-sm hover:shadow active:scale-95 transition-all flex items-center gap-1"
            >
              <span>사업 선택</span>
              <span>→</span>
            </button>
          </div>
          <div className="client-chip-list select-none">
            {selectedClients.map((c) => (
              <span key={c.id} className="client-chip animate-slide-in">
                <span>{c.name}</span>
                <span className="text-[10px] text-surface-500 font-mono">({c.clientNumber})</span>
                <span
                  onClick={() => onRemoveClient(c.id)}
                  className="client-chip-remove"
                  title="제외"
                >
                  <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="사업, 이용자(이름·전화) 또는 단체명 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none focus:border-primary-500"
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
              {clientResults.map((c) => {
                const isAlreadySelected = selectedClients.some((sc) => sc.id === c.id);
                return (
                  <button
                    key={c.id}
                    disabled={isAlreadySelected}
                    onClick={() => onAddClient(c)}
                    className={`w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors ${
                      isAlreadySelected ? 'opacity-40 cursor-not-allowed' : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-full bg-sky-100 dark:bg-sky-900/30 flex items-center justify-center text-sm text-sky-700 dark:text-sky-300 flex-shrink-0">
                        👤
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate flex items-center gap-2">
                          {c.name}
                          <span className="text-xs text-surface-500 font-mono">
                            {c.clientNumber}
                          </span>
                          {isAlreadySelected && (
                            <span className="text-[10px] text-sky-600 dark:text-sky-400 font-semibold px-1.5 py-0.5 rounded bg-sky-100/50 dark:bg-sky-900/20">
                              추가됨
                            </span>
                          )}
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
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 단체 섹션 — 검색어가 있을 때만 노출 */}
      {hasQuery && (
        <div>
          <p className="text-xs font-medium text-surface-500 mb-2 px-1">
            단체 {searchingPartners ? '검색 중...' : `(${partnerResults.length}개)`}
          </p>
          {partnerResults.length === 0 && !searchingPartners ? (
            <p className="text-xs text-surface-400 px-1 py-2">
              일치하는 단체가 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {partnerResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => onPickPartner(p)}
                  className="w-full text-left px-3 py-2 rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-900 hover:bg-surface-50 dark:hover:bg-surface-800/50 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-sm text-amber-700 dark:text-amber-300 flex-shrink-0">
                      🏢
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
                        {p.name}
                      </p>
                      <p className="text-xs text-surface-500 mt-0.5 truncate">
                        {p.partnerType.name}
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

// 단체가 먼저 선택된 상태에서 사업을 고르는 단계
function PartnerCategoryPickView({
  partner,
  categories,
  onPick,
}: {
  partner: Partner;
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
      <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
        <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
        <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
          {partner.name}
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none"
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

// 단체가 고정(Lock)된 상태의 전용 실적 입력 패널
function PartnerRecordPanel({
  partner,
  category,
  onSaved,
}: {
  partner: Partner;
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
}) {
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [session, setSession] = useState(1);
  const [headCount, setHeadCount] = useState(1);
  const [isPaid, setIsPaid] = useState<'null' | 'true' | 'false'>('null');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (headCount < 1) {
      toast.error('인원수는 1 이상이어야 합니다.');
      return;
    }
    setSaving(true);
    try {
      await createPerformanceRecord({
        recordType: 'PARTNER',
        categoryId: category.id,
        date,
        session,
        partnerId: partner.id,
        headCount,
        isPaid: isPaid === 'null' ? null : isPaid === 'true',
        note: note || null,
      });
      toast.success(`등록되었습니다. (${headCount}명)`);
      onSaved();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : '등록에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-5">
      {/* 사업·단체 헤더 */}
      <div className="grid grid-cols-2 gap-3">
        <div className="px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
          <p className="text-xs text-surface-500 mb-0.5">사업</p>
          <p className="text-sm font-semibold text-surface-900 dark:text-surface-100 truncate">
            {category.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{category.path}</p>
        </div>
        <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800">
          <p className="text-xs text-surface-500 mb-0.5">선택한 단체</p>
          <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 truncate">
            {partner.name}
          </p>
          <p className="text-[11px] text-surface-500 mt-0.5 truncate">{partner.partnerType.name}</p>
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

      <Section title="단체 실적 세부사항">
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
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
                <option value="null">해당 없음</option>
                <option value="true">유료</option>
                <option value="false">무료</option>
              </select>
            </EditField>
          </div>
          <EditField label="비고">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="특이사항 입력"
              className="w-full px-2 py-1 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
            />
          </EditField>
        </div>
      </Section>

      <div className="flex justify-end gap-2 pt-2">
        <button
          onClick={submit}
          disabled={saving}
          className="px-4 py-2 bg-primary-600 hover:bg-primary-700 disabled:opacity-50 text-white text-sm font-semibold rounded shadow active:scale-95 transition-all"
        >
          {saving ? '등록 중...' : '단체 실적 등록'}
        </button>
      </div>
    </div>
  );
}

// 이용자가 먼저 선택된 상태에서 사업을 고르는 단계.
// 직원 전용 사업은 INDIVIDUAL 대상이 아니므로 숨긴다.
function ClientCategoryPickView({
  clients,
  categories,
  onPick,
}: {
  clients: ClientListItem[];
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
        <p className="text-xs text-surface-500 mb-0.5">선택한 이용자 ({clients.length}명)</p>
        <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
          {clients.map((c) => c.name).join(', ')}
        </p>
      </div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="사업 이름·경로로 검색"
        autoFocus
        className="w-full px-3 py-2 border border-surface-300 dark:border-surface-600 rounded-lg bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 focus:outline-none"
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
  clients,
  category,
  onSaved,
}: {
  clients: ClientListItem[];
  category: CategoryNode;
  onSaved: (shouldClose?: boolean) => void;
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
        <div className="px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 max-h-20 overflow-y-auto">
          <p className="text-xs text-surface-500 mb-0.5">이용자 ({clients.length}명)</p>
          <p className="text-sm font-semibold text-sky-700 dark:text-sky-400 truncate" title={clients.map(c => c.name).join(', ')}>
            {clients.map((c) => c.name).join(', ')}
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
          lockedClients={clients}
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
  onSaved: (shouldClose?: boolean) => void;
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


