import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { format, startOfMonth, endOfMonth, subMonths } from 'date-fns';
import toast from 'react-hot-toast';
import {
  getPerformanceOverview,
  getActivityMonitor,
  type PerformanceOverview,
  type ActivityMonitor,
} from '../../lib/api/statistics';
import { useAuth } from '../../hooks/useAuth';
import { useLoadNotice, resetLoadNotice } from '../../hooks/useLoadNotice';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import { unsetPaidRecordsPath } from '../../lib/recordsLink';
import {
  ChartBarIcon,
  ExclamationTriangleIcon,
  ClipboardDocumentCheckIcon,
  UsersGroupIcon,
} from '../icons';

const RECORD_TYPE_LABEL: Record<string, string> = {
  INDIVIDUAL: '개별',
  ATTENDANCE: '출석',
  AGGREGATE: '집계',
  PARTNER: '단체',
  STAFF: '직원',
};

const ROLE_LABEL: Record<string, string> = {
  admin: '관리자',
  teamLeader: '팀장',
  employee: '직원',
  instructor: '강사',
  nutritionist: '영양사',
};

function nf(n: number): string {
  return n.toLocaleString('ko-KR');
}

/**
 * 마지막 입력 일시를 "오늘 · 3일 전 · 2026-06-20"으로 읽히게 만든다.
 * 날짜만 적으면 그게 오래된 것인지 한 번 더 세어 봐야 한다 — 이 칸은 그걸 알려고 있다.
 */
function lastInputLabel(iso: string | null): string {
  if (!iso) return '입력 이력 없음';
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '-';
  const days = Math.floor((Date.now() - then.getTime()) / 86_400_000);
  if (days <= 0) return '오늘';
  if (days === 1) return '어제';
  if (days < 14) return `${days}일 전`;
  return format(then, 'yyyy-MM-dd');
}

// <input type="month">는 사용자가 값을 지우면 빈 문자열을 준다(형식이 깨진 값도 마찬가지).
// 그 값으로 Date를 만들면 Invalid Date가 되고, format()이 렌더 도중 RangeError를 던져
// 현황판 전체가 하얗게 죽는다. 조회 구간에는 형식이 맞는 값만 들여보낸다.
const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function isMonthValue(v: string): boolean {
  return MONTH_PATTERN.test(v);
}

// 전월 대비 증감 표시
function Delta({ now, prev }: { now: number; prev: number }) {
  const diff = now - prev;
  if (diff === 0) {
    return <span className="text-xs text-surface-400">전월과 동일</span>;
  }
  const up = diff > 0;
  return (
    <span className={`text-xs font-medium ${up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
      {up ? '▲' : '▼'} {nf(Math.abs(diff))} <span className="text-surface-400 font-normal">전월 대비</span>
    </span>
  );
}

interface KpiCardProps {
  label: string;
  value: number;
  unit: string;
  prev?: number;
  accent: string;
  children?: ReactNode;
}

function KpiCard({ label, value, unit, prev, accent, children }: KpiCardProps) {
  return (
    <div className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 p-4">
      <div className="flex items-center gap-2">
        <span className={`inline-block h-2.5 w-2.5 rounded-full ${accent}`} />
        <p className="text-xs text-surface-500 dark:text-surface-400">{label}</p>
      </div>
      <p className="mt-2 text-2xl font-bold text-surface-900 dark:text-surface-100">
        {nf(value)}
        <span className="ml-1 text-sm font-normal text-surface-400">{unit}</span>
      </p>
      <div className="mt-1">{prev !== undefined ? <Delta now={value} prev={prev} /> : <span className="text-xs text-surface-400">&nbsp;</span>}</div>
      {children}
    </div>
  );
}

export default function RecordsDashboard({ canOpenRecords = false }: {
  /** 실적 목록을 볼 수 있는 사람에게만 미지정 실적 링크를 보여준다. */
  canOpenRecords?: boolean;
}) {
  const { userData } = useAuth();
  const role = userData?.role;
  const isInstructor = role === 'instructor';

  // month: 실제 조회에 쓰는 마지막 유효 값 / monthInput: 입력칸이 보여 주는 날것의 값
  const [month, setMonth] = useState(() => format(new Date(), 'yyyy-MM'));
  const [monthInput, setMonthInput] = useState(month);
  const [overview, setOverview] = useState<PerformanceOverview | null>(null);
  const [prevOverview, setPrevOverview] = useState<PerformanceOverview | null>(null);
  const [monitor, setMonitor] = useState<ActivityMonitor | null>(null);
  const [loading, setLoading] = useState(true);
  // 첫 조회가 성공했는지. 달을 옮길 때마다 알리면 읽지 않게 된다 — 처음 한 번만 알린다.
  const [loadedOnce, setLoadedOnce] = useState(false);

  const monthDate = new Date(month + '-01T00:00:00');
  const from = format(startOfMonth(monthDate), 'yyyy-MM-dd');
  const to = format(endOfMonth(monthDate), 'yyyy-MM-dd');
  const prevFrom = format(startOfMonth(subMonths(monthDate, 1)), 'yyyy-MM-dd');
  const prevTo = format(endOfMonth(subMonths(monthDate, 1)), 'yyyy-MM-dd');

  /**
   * 세 조회를 따로 센다.
   *
   * 예전에는 Promise.all로 묶어 하나가 실패하면 **셋 다 버렸다.** 지난달 비교만
   * 실패했는데 이번 달 숫자까지 빈 화면이 됐고, 안내는 "실적 현황을 불러오지
   * 못했습니다" 한 문장이라 어느 쪽이 문제인지 알 수 없었다.
   *
   * allSettled로 성공한 것은 그대로 그리고, 실패한 것만 이름을 불러 알린다.
   * 실패한 조각은 비운다 — 지난달 값을 남겨 두면 이번 달 머리글 아래에 지난달
   * 숫자가 붙은 화면이 된다.
   */
  const load = useCallback(async () => {
    setLoading(true);
    const [nowRes, prevRes, monitorRes] = await Promise.allSettled([
      getPerformanceOverview({ from, to }),
      getPerformanceOverview({ from: prevFrom, to: prevTo }),
      getActivityMonitor({ from, to }),
    ]);

    setOverview(nowRes.status === 'fulfilled' ? nowRes.value : null);
    setPrevOverview(prevRes.status === 'fulfilled' ? prevRes.value : null);
    setMonitor(monitorRes.status === 'fulfilled' ? monitorRes.value : null);
    setLoading(false);

    const failed = ([
      ['이번 달 실적을', nowRes],
      ['지난달 비교를', prevRes],
      ['운영 현황을', monitorRes],
    ] as const).filter(([, r]) => r.status === 'rejected');

    if (failed.length === 0) {
      setLoadedOnce(true);
      return;
    }

    // 실패한 조회가 여럿이면 토스트를 여러 개 띄우지 않는다 — 한 줄에 이름을 모아 적는다.
    const reason = getApiErrorMessage(
      (failed[0]![1] as PromiseRejectedResult).reason,
      '사유를 알 수 없습니다.',
    );
    toast.error(
      failed.length === 1
        ? `${failed[0]![0]} 불러오지 못했습니다. (${reason})`
        : `일부를 불러오지 못했습니다 — ${failed
            .map(([label]) => label.replace(/[을를]$/, ''))
            .join(', ')}. (${reason})`,
    );
  }, [from, to, prevFrom, prevTo]);

  useEffect(() => {
    load();
  }, [load]);

  useLoadNotice('records-dashboard', loadedOnce, '실적 현황을 불러왔습니다.');
  // 화면을 떠나면 기록을 지운다 — 다시 들어오면 한 번은 알린다.
  useEffect(() => () => resetLoadNotice('records-dashboard'), []);

  const totalNow = overview ? overview.individualTotal + overview.aggregateTotal : 0;
  // 지난달을 못 불러왔으면 비교를 그리지 않는다(undefined). 0으로 두면 "지난달 0건
  // 대비 급증"처럼 보이는데, 그건 지난달이 0이라는 뜻이 아니라 못 불러왔다는 뜻이다.
  // 아래 두 카드는 진작 prevOverview?.… 로 같은 동작이었다 — 이 카드만 0으로 새고 있었다.
  const totalPrev = prevOverview
    ? prevOverview.individualTotal + prevOverview.aggregateTotal
    : undefined;
  const topCategories = (overview?.byCategory ?? []).slice(0, 10);
  const maxTotal = topCategories.reduce((m, c) => Math.max(m, c.total), 0);
  // 서버가 이미 "손이 가야 하는 사람" 순으로 보낸다(미입력 담당 많은 순 → 입력 적은 순).
  const employees = monitor?.employeeActivity ?? [];
  // 담당 사업이 있는데 그중 안 넣은 것이 있는 사람. 담당이 없어 0건인 사람은 세지 않는다.
  const needsAttention = employees.filter((e) => e.uninputCount > 0).length;

  return (
    <div className="p-4 space-y-5">
      {/* 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">실적 현황</h1>
          <p className="mt-0.5 text-xs text-surface-400">
            {from} ~ {to}
            {isInstructor && ' · 내 담당 사업 기준'}
          </p>
        </div>
        <input
          type="month"
          value={monthInput}
          onChange={(e) => {
            const v = e.target.value;
            setMonthInput(v);
            if (isMonthValue(v)) setMonth(v);
          }}
          className="border rounded px-2 py-1 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 focus:outline-hidden focus:ring-1 focus:ring-primary-500 dark:[color-scheme:dark]"
        />
      </div>

      {/* KPI 카드 */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard label="실인원 (순 이용자)" value={overview?.uniqueClients ?? 0} unit="명" accent="bg-blue-500" />
        <KpiCard label="총 연인원" value={totalNow} unit="명" prev={loading ? undefined : totalPrev} accent="bg-indigo-500" />
        <KpiCard
          label="개별 연인원"
          value={overview?.individualTotal ?? 0}
          unit="명"
          prev={loading ? undefined : prevOverview?.individualTotal}
          accent="bg-emerald-500"
        />
        <KpiCard
          label="집계 인원"
          value={overview?.aggregateTotal ?? 0}
          unit="명"
          prev={loading ? undefined : prevOverview?.aggregateTotal}
          accent="bg-purple-500"
        />
      </div>

      {/* 유료·무료 연인원 — 셋을 더하면 총 연인원이다. 미지정을 무료에 섞지 않는다. */}
      {overview?.paidSplit && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <KpiCard
            label="무료 연인원"
            value={overview.paidSplit.free}
            unit="명"
            prev={loading ? undefined : prevOverview?.paidSplit?.free}
            accent="bg-accent-500 dark:bg-accent-400"
          />
          <KpiCard
            label="유료 연인원"
            value={overview.paidSplit.paid}
            unit="명"
            prev={loading ? undefined : prevOverview?.paidSplit?.paid}
            accent="bg-primary-500 dark:bg-primary-400"
          />
          {/* 전월 비교는 넣지 않는다 — 미지정이 늘어난 것이 초록 ▲로 보이면 좋은 일로 읽힌다. */}
          <div className="col-span-2 lg:col-span-1">
            <KpiCard
              label="유료/무료 미지정"
              value={overview.paidSplit.unset}
              unit="명"
              accent="bg-surface-400 dark:bg-surface-500"
            >
              {canOpenRecords && overview.paidSplit.unsetRecords > 0 && (
                <Link
                  to={unsetPaidRecordsPath(from, to)}
                  className="mt-1 inline-flex min-h-12 items-center text-sm font-medium text-primary-600 dark:text-primary-400 hover:underline"
                >
                  미지정 실적 {nf(overview.paidSplit.unsetRecords)}건 보기 →
                </Link>
              )}
            </KpiCard>
          </div>
        </div>
      )}

      {loading && <p className="text-center text-sm text-surface-400 py-4">불러오는 중…</p>}

      {!loading && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {/* 사업별 Top */}
          <section className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800">
            <header className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 px-4 py-3">
              <ChartBarIcon className="w-5 h-5 text-primary-500" />
              <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">사업별 실적 Top 10</h2>
            </header>
            <div className="p-4">
              {topCategories.length === 0 ? (
                <p className="py-6 text-center text-sm text-surface-400">이 기간에 입력된 실적이 없습니다.</p>
              ) : (
                <ul className="space-y-2.5">
                  {topCategories.map((c) => (
                    <li key={c.path}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate text-surface-800 dark:text-surface-200" title={c.path}>
                          {c.name}
                        </span>
                        <span className="shrink-0 text-surface-500 dark:text-surface-400">
                          연 {nf(c.total)}명 · 실 {nf(c.unique)}명
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded-full bg-surface-100 dark:bg-surface-700">
                        <div
                          className="h-1.5 rounded-full bg-primary-500"
                          style={{ width: maxTotal > 0 ? `${Math.max(3, (c.total / maxTotal) * 100)}%` : '0%' }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 최근 입력 활동 */}
          <section className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800">
            <header className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 px-4 py-3">
              <ClipboardDocumentCheckIcon className="w-5 h-5 text-primary-500" />
              <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">최근 입력 활동</h2>
            </header>
            <div className="p-4">
              {(monitor?.recentRecords.length ?? 0) === 0 ? (
                <p className="py-6 text-center text-sm text-surface-400">최근 입력된 실적이 없습니다.</p>
              ) : (
                <ul className="divide-y divide-surface-100 dark:divide-surface-700">
                  {monitor!.recentRecords.map((rec) => (
                    <li key={rec.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate text-surface-800 dark:text-surface-200" title={rec.categoryPath}>
                          <span className="mr-1.5 inline-block rounded bg-surface-100 dark:bg-surface-700 px-1.5 py-0.5 text-xs text-surface-500 dark:text-surface-300">
                            {RECORD_TYPE_LABEL[rec.recordType] ?? rec.recordType}
                          </span>
                          {rec.categoryName}
                        </p>
                        <p className="text-xs text-surface-400">{rec.createdByName} · {rec.date}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 미입력 사업 */}
          <section className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800">
            <header className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 px-4 py-3">
              <ExclamationTriangleIcon className="w-5 h-5 text-amber-500" />
              <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">
                미입력 사업
                <span className="ml-1.5 text-surface-400">{nf(monitor?.uninputCategories.length ?? 0)}건</span>
              </h2>
            </header>
            <div className="max-h-72 overflow-y-auto p-4">
              {(monitor?.uninputCategories.length ?? 0) === 0 ? (
                <p className="py-6 text-center text-sm text-surface-400">모든 활성 사업에 실적이 입력되었습니다. 👍</p>
              ) : (
                <ul className="space-y-2">
                  {monitor!.uninputCategories.map((c) => (
                    <li key={c.id} className="flex items-baseline justify-between gap-2 text-sm">
                      <span className="truncate text-surface-800 dark:text-surface-200" title={c.path}>
                        {c.name}
                      </span>
                      <span className="shrink-0 text-xs text-surface-400">
                        {c.assignees.length > 0 ? c.assignees.join(', ') : '담당자 미지정'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 직원별 입력 현황 — instructor에게는 숨김
              건수만 보여 주던 자리다. "0건"이 담당 사업이 없어서인지, 담당이 다섯인데
              하나도 안 넣어서인지 구별되지 않았다. 담당 중 미입력 수와 마지막 입력을
              같이 놓아 그 둘을 가른다. */}
          {!isInstructor && (
            <section className="rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800">
              <header className="flex items-center gap-2 border-b border-surface-200 dark:border-surface-700 px-4 py-3">
                <UsersGroupIcon className="w-5 h-5 text-primary-500" />
                <h2 className="text-sm font-semibold text-surface-900 dark:text-surface-100">직원별 입력 현황</h2>
                {needsAttention > 0 && (
                  <span className="ml-auto rounded-full bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                    확인 필요 {nf(needsAttention)}명
                  </span>
                )}
              </header>
              <div className="max-h-72 overflow-y-auto">
                {employees.length === 0 ? (
                  <p className="py-6 text-center text-sm text-surface-400">등록된 직원이 없습니다.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-surface-50 dark:bg-surface-900 text-xs text-surface-500 dark:text-surface-400">
                      <tr>
                        <th className="px-4 py-2 text-left font-medium">이름</th>
                        <th className="px-2 py-2 text-right font-medium">입력</th>
                        <th className="px-2 py-2 text-right font-medium">미입력 사업</th>
                        <th className="px-4 py-2 text-right font-medium">마지막 입력</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-100 dark:divide-surface-700">
                      {employees.map((e) => (
                        <tr
                          key={e.id}
                          className={e.uninputCount > 0 ? 'bg-amber-50/50 dark:bg-amber-950/20' : undefined}
                        >
                          <td className="px-4 py-1.5 text-surface-800 dark:text-surface-200">
                            {e.name}
                            <span className="ml-1 text-xs text-surface-400">{ROLE_LABEL[e.role] ?? e.role}</span>
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums text-surface-600 dark:text-surface-300">
                            {e.count === 0 ? <span className="text-amber-600 dark:text-amber-400">0건</span> : `${nf(e.count)}건`}
                          </td>
                          <td className="px-2 py-1.5 text-right tabular-nums">
                            {e.assignedCount === 0 ? (
                              // 담당 사업이 없으면 0건이 당연하다 — 미입력으로 셀 것이 없다.
                              <span className="text-surface-400">담당 없음</span>
                            ) : e.uninputCount === 0 ? (
                              <span className="text-surface-400">없음</span>
                            ) : (
                              <span className="font-medium text-amber-700 dark:text-amber-400">
                                {nf(e.uninputCount)}/{nf(e.assignedCount)}개
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-1.5 text-right text-xs text-surface-500 dark:text-surface-400">
                            {lastInputLabel(e.lastInputAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <p className="border-t border-surface-200 dark:border-surface-700 px-4 py-2 text-xs text-surface-400">
                입력·미입력은 보고 있는 달({month}) 기준입니다. 마지막 입력은 기간과 무관하게 가장 최근입니다.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
