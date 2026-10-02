import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getClientStats, type ClientStatResult } from '../../../lib/api/statistics';
import { computeAge, GENDER_LABEL } from '../../../types/client';
import { DEFAULT_LEVEL_LABELS } from '../../../types/category';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';
import { useClientSearch } from '../../../hooks/useClientSearch';

interface Props {
  startDate: string;
  endDate: string;
  /**
   * 고른 이용자를 위쪽 화면에 알린다.
   *
   * 머리글의 "실적 엑셀 내보내기"가 이 탭에서도 기간 전체를 통째로 내려받고 있었다.
   * 한 사람을 보고 있는데 기관 전체가 나오는 것은 놀랄 일이고, 개인정보 측면에서도
   * 필요 이상으로 많이 나간다.
   */
  onSelectedClientChange?: (client: { id: string; name: string } | null) => void;
  /** 기관이 회계연도별로 정한 분류 단계 이름. 참여 횟수표의 각 줄이 몇 단계인지 적는 데 쓴다. */
  levelLabels?: string[];
}

export default function ClientStatsTab({
  startDate,
  endDate,
  onSelectedClientChange,
  levelLabels,
}: Props) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState<ClientStatResult | null>(null);
  const [loading, setLoading] = useState(false);

  // 디바운스·취소·상한은 useClientSearch가 맡는다.
  const { results: matches, searching } = useClientSearch(query, {
    onError: (err) => toast.error(getApiErrorMessage(err, '이용자 검색 실패')),
  });

  // 이 탭을 떠나면 선택을 지운다 — 다른 탭의 내보내기까지 한 사람으로 좁혀지면 안 된다.
  useEffect(() => () => onSelectedClientChange?.(null), [onSelectedClientChange]);

  useEffect(() => {
    if (!selectedId) {
      setStats(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getClientStats(selectedId, { from: startDate, to: endDate })
      .then((res) => { if (!cancelled) setStats(res); })
      .catch((err) => { if (!cancelled) toast.error(getApiErrorMessage(err, '이용자 통계를 불러오지 못했습니다.')); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, startDate, endDate]);

  const age = useMemo(() => computeAge(stats?.client.profile?.birthDate ?? null), [stats]);
  const labels = levelLabels?.length ? levelLabels : [...DEFAULT_LEVEL_LABELS];

  // 기본은 세부분류 줄만. 상위 분류까지 펼쳐 보고 싶으면 "단계별로 보기"를 켠다.
  const [showTree, setShowTree] = useState(false);

  // 출력할 서비스 고르기 — 어느 단계의 분류에서 고를지와, 고른 분류 경로들.
  // 아무것도 고르지 않으면 전부 보인다.
  const [filterDepth, setFilterDepth] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // 다른 이용자를 고르면 이전 사람 기준으로 고른 분류는 지운다.
  useEffect(() => { setPicked(new Set()); }, [selectedId]);

  const maxDepth = useMemo(() => maxPathDepth(stats?.byCategory ?? []), [stats]);
  // 세부분류(맨 아래)는 고를 대상이 아니다 — 고를 수 있는 건 그 위 단계까지.
  const depthOptions = Array.from({ length: Math.max(0, maxDepth - 1) }, (_, i) => i);
  const depth = Math.min(filterDepth, Math.max(0, maxDepth - 2));
  const filterOptions = useMemo(() => groupsAtDepth(stats?.byCategory ?? [], depth), [stats, depth]);

  const visibleCategories = useMemo(
    () => (stats?.byCategory ?? []).filter((r) => inPicked(r.path, picked)),
    [stats, picked],
  );
  const visibleTimeline = useMemo(() => {
    if (!stats || picked.size === 0) return stats?.timeline ?? [];
    // 타임라인 줄은 categoryId로 참여 횟수표의 경로를 찾아 같은 기준으로 거른다.
    const pathById = new Map(stats.byCategory.map((r) => [r.categoryId, r.path]));
    return stats.timeline.filter((t) => inPicked(pathById.get(t.categoryId) ?? '', picked));
  }, [stats, picked]);

  const breakdown = useMemo(() => buildCategoryBreakdown(visibleCategories), [visibleCategories]);
  const leafRows = useMemo(
    () => [...visibleCategories].sort((a, b) => a.path.localeCompare(b.path, 'ko')),
    [visibleCategories],
  );
  const pickedNames = filterOptions.filter((o) => picked.has(o.key)).map((o) => o.label);

  function togglePick(key: string) {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  return (
    <div className="flex flex-1 overflow-hidden">
      <aside className="w-72 border-r border-gray-200 dark:border-gray-700 overflow-y-auto p-3 bg-gray-50 dark:bg-gray-900">
        <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">이용자 검색</h2>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="이름 또는 이용자번호"
          className="w-full rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-2 py-1.5 text-sm text-gray-900 dark:text-gray-100"
        />
        <ul className="mt-2 space-y-0.5">
          {matches.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(c.id);
                  onSelectedClientChange?.({ id: c.id, name: c.name });
                }}
                className={`w-full text-left px-2 py-1.5 rounded text-sm
                  ${selectedId === c.id
                    ? 'bg-blue-100 dark:bg-blue-900 text-blue-900 dark:text-blue-100'
                    : 'hover:bg-gray-200 dark:hover:bg-gray-800 text-gray-800 dark:text-gray-200'}`}
              >
                <div className="font-medium">{c.name}</div>
                <div className="text-[11px] text-surface-500 dark:text-surface-400">{c.clientNumber}</div>
              </button>
            </li>
          ))}
          {query.trim() && !searching && matches.length === 0 && (
            <li className="text-xs text-surface-500 dark:text-surface-400 px-2 py-2">검색 결과가 없습니다.</li>
          )}
        </ul>
      </aside>

      <main className="flex-1 overflow-auto p-6">
        {!selectedId ? (
          <div className="text-surface-500 dark:text-surface-400 text-center mt-16">왼쪽에서 이용자를 검색·선택하세요.</div>
        ) : loading ? (
          <div className="text-surface-500 dark:text-surface-400">불러오는 중...</div>
        ) : !stats ? null : (
          <div className="space-y-6 max-w-4xl print-area">
            {/* 인쇄 전용 스타일 — 출석부 매트릭스(EnrollmentMatrixPanel)와 같은 방식.
                왼쪽 검색 목록·버튼은 빼고 고른 이용자의 현황만 종이에 남긴다. */}
            <style dangerouslySetInnerHTML={{ __html: `
              @media print {
                aside, nav, header, .no-print, button, select, input { display: none !important; }
                body, html, main, #root { background: white !important; color: black !important;
                  margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important; }
                .print-area { max-width: none !important; }
                table { width: 100% !important; border-collapse: collapse !important; font-size: 11px !important; }
                th, td { border: 1px solid #111 !important; color: black !important;
                  background: transparent !important; padding: 4px 6px !important; }
                thead { display: table-header-group !important; }
                tr { page-break-inside: avoid !important; }
                section { page-break-inside: auto !important; }
              }
            ` }} />

            <div className="flex items-center justify-between no-print">
              <p className="text-xs text-surface-500 dark:text-surface-400">
                조회 기간 {startDate} ~ {endDate}
              </p>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-2 font-medium rounded bg-surface-100 text-surface-700 hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700 border border-surface-300 dark:border-surface-600"
              >
                <svg className="w-3.5 h-3.5 text-surface-500 dark:text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.821V21h10.56v-7.179m-10.56 0A1.97 1.97 0 0 1 5 11.85V8a1.97 1.97 0 0 1 1.97-1.97h10.06c1.087 0 1.97.882 1.97 1.97v3.85c0 1.087-.882 1.97-1.97 1.97m-10.56 0h10.56M16.5 7.5h.008v.008H16.5V7.5Zm-3-3.75h-3A1.5 1.5 0 0 0 9 5.25v1.5h6v-1.5a1.5 1.5 0 0 0-1.5-1.5Z" />
                </svg>
                서비스 현황 인쇄
              </button>
            </div>

            {/* 출력할 서비스 고르기 — 화면과 인쇄 모두 고른 분류 아래 기록만 남긴다 */}
            {depthOptions.length > 0 && (
              <section className="no-print rounded-lg border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 p-3">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <h3 className="text-sm font-semibold text-surface-700 dark:text-surface-300">출력할 서비스</h3>
                  <select
                    value={depth}
                    onChange={(e) => {
                      setFilterDepth(Number(e.target.value));
                      setPicked(new Set());
                    }}
                    aria-label="고를 분류 단계"
                    className="text-xs rounded border border-surface-300 dark:border-surface-600 bg-white dark:bg-surface-800 px-2 py-1 text-surface-900 dark:text-surface-100"
                  >
                    {depthOptions.map((d) => (
                      <option key={d} value={d}>{labels[d] ?? `${d + 1}단계`} 기준</option>
                    ))}
                  </select>
                  <span className="text-xs text-surface-500 dark:text-surface-400">
                    {picked.size === 0 ? '고르지 않으면 전부 나옵니다.' : `${picked.size}개 선택`}
                  </span>
                  {picked.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setPicked(new Set())}
                      className="text-xs px-2 py-1 rounded border border-surface-300 dark:border-surface-600 bg-surface-100 dark:bg-surface-800 text-surface-700 dark:text-surface-300 hover:bg-surface-200 dark:hover:bg-surface-700"
                    >
                      선택 해제
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {filterOptions.map((o) => (
                    <label key={o.key} className="flex items-center gap-1.5 min-h-[32px] cursor-pointer text-sm text-surface-800 dark:text-surface-200">
                      <input type="checkbox" checked={picked.has(o.key)} onChange={() => togglePick(o.key)} />
                      {/* 이름과 횟수를 한 덩어리로 — 아래 단계별 표의 같은 이름과 구분된다 */}
                      {`${o.label} (${o.sessions}회)`}
                    </label>
                  ))}
                </div>
              </section>
            )}

            {picked.size > 0 && (
              <p className="text-xs text-surface-600 dark:text-surface-400">
                출력 범위: {pickedNames.join(', ')}
              </p>
            )}

            {/* 이용자 카드 */}
            <section className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
              <h3 className="text-base font-bold text-gray-900 dark:text-gray-100 mb-3">이용자 카드</h3>
              <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-2 text-sm">
                <Info label="이름" value={stats.client.name} />
                <Info label="이용자번호" value={stats.client.clientNumber} />
                <Info label="성별" value={stats.client.profile?.gender ? GENDER_LABEL[stats.client.profile.gender] : '-'} />
                <Info label="생년월일" value={stats.client.profile?.birthDate ?? '-'} />
                <Info label="나이" value={age !== null ? `${age}세` : '-'} />
                <Info label="연락처" value={stats.client.profile?.phone ?? '-'} />
                <Info label="주소" value={stats.client.profile?.address ?? '-'} className="md:col-span-2" />
                <Info label="행정동" value={stats.client.profile?.adminDistrict?.name ?? '-'} />
                <Info label="소득구분" value={stats.client.profile?.incomeBracket?.name ?? '-'} />
              </dl>
            </section>

            {/* 프로그램별 참여 횟수 */}
            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300">프로그램별 참여 횟수</h3>
                <label className="no-print flex items-center gap-1.5 cursor-pointer text-xs text-surface-600 dark:text-surface-400">
                  <input type="checkbox" checked={showTree} onChange={(e) => setShowTree(e.target.checked)} />
                  단계별로 보기
                </label>
              </div>
              {visibleCategories.length === 0 ? (
                <p className="text-sm text-surface-500 dark:text-surface-400">기간 내 참여 기록이 없습니다.</p>
              ) : !showTree ? (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
                      <th className="py-2 px-3 font-semibold">{labels[maxDepth - 1] ?? '세부분류'}</th>
                      <th className="py-2 px-3 font-semibold text-right">횟수</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leafRows.map((r) => (
                      <tr key={r.categoryId} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">{r.name}</td>
                        <td className="py-1.5 px-3 text-right tabular-nums">{r.sessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
                      <th className="py-2 px-3 font-semibold">사업 분류</th>
                      <th className="py-2 px-3 font-semibold text-right">횟수</th>
                    </tr>
                  </thead>
                  <tbody>
                    {breakdown.map((row) => (
                      <tr key={row.key} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">
                          {/* 들여쓰기는 td 여백이 아니라 안쪽 span에 준다 — 인쇄 CSS가 셀 여백을 덮어쓴다. */}
                          <span style={{ marginLeft: `${row.depth * 14}px` }}>
                            <span className="text-[11px] text-surface-500 dark:text-surface-400 mr-1.5">
                              {labels[row.depth] ?? `${row.depth + 1}단계`}
                            </span>
                            <span className={row.depth === 0 ? 'font-semibold' : ''}>{row.label}</span>
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums">{row.sessions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* 날짜별 참여 프로그램 */}
            <section>
              <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">날짜별 참여 프로그램</h3>
              {visibleTimeline.length === 0 ? (
                <p className="text-sm text-surface-500 dark:text-surface-400">기간 내 참여 기록이 없습니다.</p>
              ) : (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 text-left">
                      <th className="py-2 px-3 font-semibold w-32">날짜</th>
                      <th className="py-2 px-3 font-semibold w-64">사업세부분류</th>
                      {/* 실적 입력 화면의 "활동" 칸과 같은 값이라 이름을 맞춘다 */}
                      <th className="py-2 px-3 font-semibold">활동</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleTimeline.map((row, idx) => (
                      <tr key={idx} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-1.5 px-3 text-gray-700 dark:text-gray-300 tabular-nums">{row.date}</td>
                        <td className="py-1.5 px-3 text-gray-900 dark:text-gray-100">{row.categoryName}</td>
                        <td className="py-1.5 px-3 text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">
                          {row.note || <span className="text-surface-400">-</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

type CategoryCountRow = { path: string; name: string; sessions: number };

function pathParts(path: string): string[] {
  return path.split('/').filter(Boolean);
}

/** 이 이용자의 기록 중 가장 깊은 분류 단계 수 (세부분류 포함). */
function maxPathDepth(rows: CategoryCountRow[]): number {
  return rows.reduce((max, r) => Math.max(max, pathParts(r.path).length), 0);
}

/** depth 단계(0이 맨 위)의 분류들 — 고르기 체크박스 목록. key는 그 단계까지의 경로. */
function groupsAtDepth(rows: CategoryCountRow[], depth: number) {
  const map = new Map<string, { key: string; label: string; sessions: number }>();
  for (const r of rows) {
    const parts = pathParts(r.path);
    // 세부분류 자신은 고를 대상이 아니다 — 그보다 위 단계가 있어야 한다.
    if (parts.length <= depth + 1) continue;
    const key = parts.slice(0, depth + 1).join('/');
    const g = map.get(key) ?? { key, label: parts[depth]!, sessions: 0 };
    g.sessions += r.sessions;
    map.set(key, g);
  }
  return [...map.values()].sort((a, b) => a.key.localeCompare(b.key, 'ko'));
}

/** 고른 분류가 없으면 전부, 있으면 그 경로 아래에 있는 것만. */
function inPicked(path: string, picked: Set<string>): boolean {
  if (picked.size === 0) return true;
  const joined = pathParts(path).join('/');
  for (const key of picked) if (joined === key || joined.startsWith(`${key}/`)) return true;
  return false;
}

/** 참여 횟수표의 한 줄. depth 0이 맨 위 분류다. */
interface BreakdownRow {
  key: string;
  depth: number;
  label: string;
  sessions: number;
}

/**
 * 프로그램별 참여 횟수를 분류 단계대로 펼친다.
 *
 * 세부분류 이름만 늘어놓으면 그 프로그램이 어느 사업에 속한 것인지 알 수 없고,
 * 같은 이름의 세부분류가 다른 상위 아래에 또 있으면 한 줄인지 두 줄인지도 헷갈린다.
 * 위 단계부터 차례로 적고, 상위 줄에는 그 아래 전부를 더한 수를 적는다.
 */
function buildCategoryBreakdown(
  rows: Array<{ path: string; name: string; sessions: number }>,
): BreakdownRow[] {
  // 경로 접두사 → 그 아래 합계.
  const totals = new Map<string, number>();
  for (const r of rows) {
    const parts = r.path.split('/').filter(Boolean);
    // path가 비어 있는 데이터는 이름 한 줄로만 센다.
    const segments = parts.length > 0 ? parts : [r.name];
    for (let i = 0; i < segments.length; i++) {
      const key = segments.slice(0, i + 1).join('/');
      totals.set(key, (totals.get(key) ?? 0) + r.sessions);
    }
  }

  const out: BreakdownRow[] = [];
  // 같은 단계에서는 횟수가 많은 것부터, 같으면 이름 순.
  const walk = (prefix: string, depth: number) => {
    const children: Array<[string, number]> = [];
    for (const [key, sessions] of totals) {
      if (prefix ? !key.startsWith(`${prefix}/`) : false) continue;
      const rest = prefix ? key.slice(prefix.length + 1) : key;
      if (!rest || rest.includes('/')) continue;
      children.push([key, sessions]);
    }
    children
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ko'))
      .forEach(([key, sessions]) => {
        out.push({ key, depth, label: key.split('/').pop() ?? key, sessions });
        walk(key, depth + 1);
      });
  };
  walk('', 0);
  return out;
}

function Info({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs text-surface-500 dark:text-surface-400 dark:text-gray-400">{label}</dt>
      <dd className="text-sm text-gray-900 dark:text-gray-100">{value}</dd>
    </div>
  );
}
