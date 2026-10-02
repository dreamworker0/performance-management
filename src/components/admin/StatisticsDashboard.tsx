import { useEffect, useState, Suspense } from 'react';
import toast from 'react-hot-toast';
import { getCategories, getCategoryYearPolicy } from '../../lib/api/categories';
import { exportPerformanceRecords } from '../../lib/api/performance';
import ExportReasonModal from './ExportReasonModal';
import type { CategoryTreeItem } from '../../types/category';
import { buildCategoryTree, DEFAULT_LEVEL_LABELS } from '../../types/category';
import CategoryStatsTab from './statistics/CategoryStatsTab';
import ClientStatsTab from './statistics/ClientStatsTab';
import AgeStatsTab from './statistics/AgeStatsTab';
import { lazyWithRetry } from '../../lib/lazyWithRetry';
import { useFiscalYear } from '../../hooks/useFiscalYear';
import { resetLoadNotice } from '../../hooks/useLoadNotice';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { DATE_INPUT_MAX, isSupportedDateInput } from '../../lib/dateUtils';

// 그래프 탭만 recharts(≈374KB)를 끌어온다. 그래프 탭을 열 때만 로드되도록 지연 import.
const GraphStatsTab = lazyWithRetry(() => import('./statistics/GraphStatsTab'));
const CategoryRosterTab = lazyWithRetry(() => import('./statistics/CategoryRosterTab'));

type TabKey = 'category' | 'roster' | 'client' | 'age' | 'graph';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'category', label: '사업 분류별 실적' },
  { key: 'roster', label: '사업별 참여자 명단' },
  { key: 'client', label: '이용자별 서비스 현황' },
  { key: 'age', label: '나이대별 실적' },
  { key: 'graph', label: '그래프 통계' },
];

export default function StatisticsDashboard() {
  // 조회 구간 기본값은 기관이 선언한 활성 회계연도를 따른다 (사업 관리·실적 입력과 같은 기준)
  const { year: activeYear } = useFiscalYear();
  const [startDate, setStartDate] = useState(`${activeYear}-01-01`);
  const [endDate, setEndDate] = useState(`${activeYear}-12-31`);
  const [activeTab, setActiveTab] = useState<TabKey>('category');
  const [tree, setTree] = useState<CategoryTreeItem[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  // 이용자별 서비스 현황 탭에서 고른 사람. 내보내기 범위를 그 사람으로 좁힌다.
  const [selectedClient, setSelectedClient] = useState<{ id: string; name: string } | null>(null);
  // 사업 선택 트리에서 체크한 부서·사업 — 탭이 알려준다. 탭을 옮기면 비운다.
  const [exportScope, setExportScope] = useState<{ categoryIds: string[]; label: string } | null>(null);
  /**
   * 내보내기 사유.
   *
   * 실적 엑셀에는 이용자 이름·이용자번호가 줄줄이 들어간다. 무엇 때문에 내려받았는지가
   * 남지 않으면 나중에 유출 의심이 있어도 경위를 되짚을 수 없다.
   * 서버도 사유 없이는 거절한다 — 화면에서만 물으면 요청을 직접 불러 건너뛸 수 있다.
   */
  const [reasonOpen, setReasonOpen] = useState(false);
  // 집계 기준·열 머리글에 쓰는 단계명. 회계연도(시작일 연도) 정책을 따른다.
  const [levelLabels, setLevelLabels] = useState<string[]>([...DEFAULT_LEVEL_LABELS]);

  // "불러왔습니다" 알림은 이 화면에 처음 들어왔을 때 한 번이다. 떠날 때 기록을 지워
  // 다시 들어오면 다시 한 번 알린다(탭 사이 이동으로는 다시 알리지 않는다).
  useEffect(() => () => {
    resetLoadNotice('statistics');
    // 그래프 탭은 recharts를 내려받는 별도의 기다림이라 알림을 따로 센다.
    resetLoadNotice('statistics-graph');
    // 회원 통계는 실적이 아니라 등록 이용자 분포 — 조회도 따로다.
    resetLoadNotice('statistics-member');
  }, []);

  // 활성 회계연도는 기관 설정을 읽어온 뒤 확정된다(초기값은 올해). 확정 시점에 구간을 옮긴다.
  useEffect(() => {
    setStartDate(`${activeYear}-01-01`);
    setEndDate(`${activeYear}-12-31`);
  }, [activeYear]);

  // 회계연도 = 시작일 연도 (서버 getStatisticsByCategory의 from.getUTCFullYear()와 일치)
  const fiscalYear = Number(startDate.slice(0, 4));

  // 사업 트리도 조회 구간의 회계연도로 맞춘다.
  // 예전에는 year를 안 넘겨 늘 올해 트리를 받아, 다른 연도를 조회하면 실적은 나오는데
  // 트리가 비어(또는 엉뚱한 연도로) 집계 행이 사라졌다.
  useEffect(() => {
    if (!Number.isFinite(fiscalYear)) return;
    let cancelled = false;
    // 여기서 setLoading(true)를 하면 안 된다 — loading은 화면 전체를 "불러오는 중"으로
    // 갈아치우므로 연도를 바꾸는 순간 날짜 입력까지 사라진다. 첫 로드만 스피너를 쓴다.
    (async () => {
      try {
        const rows = await getCategories(fiscalYear);
        if (cancelled) return;
        setTree(buildCategoryTree(rows));
      } catch (err) {
        // 한 문장으로 뭉개지 않는다 — "가끔 못 불러온다"는 제보를 좁힐 단서가 사유뿐이다.
        if (!cancelled) toast.error(getApiErrorMessage(err, '사업 트리를 불러오지 못했습니다.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [fiscalYear]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const policy = await getCategoryYearPolicy(fiscalYear);
        if (cancelled) return;
        setLevelLabels(policy?.levelLabels?.length ? policy.levelLabels : [...DEFAULT_LEVEL_LABELS]);
      } catch {
        if (!cancelled) setLevelLabels([...DEFAULT_LEVEL_LABELS]);
      }
    })();
    return () => { cancelled = true; };
  }, [fiscalYear]);

  function toggleExpand(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // 이용자 한 명을 보고 있으면 그 사람 것만 내보낸다. 그 탭이 아니거나 아직 아무도
  // 고르지 않았으면 예전처럼 기간 전체다.
  const exportClient = activeTab === 'client' ? selectedClient : null;
  // 이용자 탭이 아니면 체크한 사업으로 좁힌다. 아무것도 체크하지 않았으면 기간 전체.
  const exportCategories = activeTab !== 'client' ? exportScope : null;

  async function handleExportExcel(reason: string) {
    if (reason.length < 2) {
      toast.error('내보내는 사유를 적어주세요.');
      return;
    }
    setExporting(true);
    try {
      const records = await exportPerformanceRecords({
        from: startDate,
        to: endDate,
        reason,
        ...(exportClient ? { clientId: exportClient.id } : {}),
        ...(exportCategories ? { categoryIds: exportCategories.categoryIds } : {}),
      });
      // 통계 탭(AgeStatsTab·CategoryStatsTab)과 동일하게 동적 import로 통일해
      // excelExport(및 xlsx)를 별도 청크로 분리한다.
      const { downloadPerformanceExcel } = await import('../../lib/excelExport');
      const success = await downloadPerformanceExcel(
        records,
        `실적내역_${exportClient ? exportClient.name : exportCategories ? exportCategories.label : '전체'}_${startDate}_${endDate}`,
        { onError: (msg) => toast.error(msg) },
      );
      if (success) {
        toast.success('엑셀 파일이 다운로드되었습니다.');
        setReasonOpen(false);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '다운로드 중 오류가 발생했습니다.');
    } finally {
      setExporting(false);
    }
  }

  if (loading) {
    return <div className="p-8 text-gray-500">불러오는 중...</div>;
  }

  return (
    <div className="flex flex-col h-full">
      <header className="flex flex-col gap-3 px-6 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <h1 className="text-xl font-bold text-gray-900 dark:text-gray-100">통계</h1>
          <div className="flex items-center gap-3 flex-wrap">
            <button
              onClick={() => setReasonOpen(true)}
              disabled={exporting}
              className="btn-secondary btn-sm flex items-center gap-1.5 border-surface-300 dark:border-surface-700 hover:border-primary-500 text-surface-700 dark:text-surface-300 rounded-lg text-sm px-3 py-1"
            >
              {exporting ? (
                <span className="w-3.5 h-3.5 border-2 border-surface-500/30 border-t-surface-500 rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4 text-surface-500" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
              )}
              {exportClient
                ? `${exportClient.name} 실적 내보내기`
                : exportCategories ? '선택한 사업 실적 내보내기' : '실적 엑셀 내보내기'}
            </button>
            <label className="text-xs font-semibold text-gray-500 dark:text-gray-400">기간</label>
            <div className="flex items-center gap-1">
              <input
                type="date"
                max={DATE_INPUT_MAX}
                value={startDate}
                onChange={(e) => {
                  if (isSupportedDateInput(e.target.value)) setStartDate(e.target.value);
                }}
                className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm text-gray-900 dark:text-gray-100"
              />
              <span className="text-gray-500 text-sm">~</span>
              <input
                type="date"
                max={DATE_INPUT_MAX}
                value={endDate}
                onChange={(e) => {
                  if (isSupportedDateInput(e.target.value)) setEndDate(e.target.value);
                }}
                className="rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1 text-sm text-gray-900 dark:text-gray-100"
              />
            </div>
          </div>
        </div>
        <nav className="flex gap-1 -mb-4">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => {
                setActiveTab(tab.key);
                setExportScope(null);
              }}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors
                ${activeTab === tab.key
                  ? 'border-primary-500 text-primary-600 dark:text-primary-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200'}`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      {/* 내보내기 사유 — 남는 기록이 있어야 나중에 경위를 되짚을 수 있다.
          관리자는 "기관 설정 > 감사 로그"에서 이 사유를 본다. */}
      <ExportReasonModal
        open={reasonOpen}
        title="실적 엑셀 내보내기"
        description={`${exportClient
          ? `${exportClient.name} 님의 실적을 내려받습니다.`
          : exportCategories
            ? `선택한 사업(${exportCategories.label})의 실적만 내려받습니다.`
            : '선택한 사업이 없어 기간 안의 기관 전체 실적을 내려받습니다.'} 이용자 이름·이용자번호가 함께 담기므로 사유를 남깁니다.`}
        footnote={`기간 ${startDate} ~ ${endDate} · 남긴 사유는 기관 관리자가 감사 로그에서 봅니다.`}
        busy={exporting}
        onClose={() => setReasonOpen(false)}
        onSubmit={handleExportExcel}
      />

      {activeTab === 'category' && (
        <CategoryStatsTab
          tree={tree}
          onExportScopeChange={setExportScope}
          startDate={startDate}
          endDate={endDate}
          expanded={expanded}
          onToggle={toggleExpand}
          levelLabels={levelLabels}
        />
      )}
      {activeTab === 'roster' && (
        <Suspense fallback={<div className="py-12 text-center text-sm text-surface-500 dark:text-surface-400">명단 화면을 불러오는 중…</div>}>
          <CategoryRosterTab
            tree={tree}
            onExportScopeChange={setExportScope}
            startDate={startDate}
            endDate={endDate}
            expanded={expanded}
            onToggle={toggleExpand}
          />
        </Suspense>
      )}
      {activeTab === 'client' && (
        <ClientStatsTab
          startDate={startDate}
          endDate={endDate}
          onSelectedClientChange={setSelectedClient}
          levelLabels={levelLabels}
        />
      )}
      {activeTab === 'age' && (
        <AgeStatsTab
          tree={tree}
          onExportScopeChange={setExportScope}
          startDate={startDate}
          endDate={endDate}
          expanded={expanded}
          onToggle={toggleExpand}
          levelLabels={levelLabels}
        />
      )}
      {activeTab === 'graph' && (
        <Suspense fallback={<div className="py-12 text-center text-sm text-surface-500 dark:text-surface-400">그래프를 불러오는 중…</div>}>
          <GraphStatsTab
            tree={tree}
            onExportScopeChange={setExportScope}
            startDate={startDate}
            endDate={endDate}
            expanded={expanded}
            onToggle={toggleExpand}
            levelLabels={levelLabels}
          />
        </Suspense>
      )}
    </div>
  );
}
