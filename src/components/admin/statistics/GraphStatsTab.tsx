import { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { getApiErrorMessage } from '../../../lib/api/errorMessage';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { CategoryTreeView } from './shared/CategoryTreeView';
import { collectLeaves, collectAllLeaves, compressCheckedIds } from './shared/categoryTreeUtils';
import { useExportScopeReport, type ExportScope } from './shared/useExportScopeReport';
import type { CategoryTreeItem } from '../../../types/category';
import {
  getPerformanceOverview, getMemberStats,
  type PerformanceOverview, type MemberStats, type GenderBand, type ExtraFieldStat,
} from '../../../lib/api/statistics';
import { useAuth } from '../../../hooks/useAuth';
import { useLoadNotice } from '../../../hooks/useLoadNotice';

type SubTab = 'performance' | 'member';

interface Props {
  tree: CategoryTreeItem[];
  startDate: string;
  endDate: string;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  /** 회계연도 분류 단계명 (집계 기준에 사용) */
  levelLabels: string[];
  /** 고른 사업을 위쪽 "실적 엑셀 내보내기"에 알린다 */
  onExportScopeChange?: (scope: ExportScope | null) => void;
}

const C = {
  male: '#3b82f6',
  female: '#ec4899',
  unknown: '#94a3b8',
  paid: '#f59e0b',
  free: '#14b8a6',
  palette: ['#6366f1', '#22c55e', '#f59e0b', '#ec4899', '#3b82f6', '#ef4444', '#14b8a6', '#a855f7', '#eab308', '#06b6d4', '#f97316', '#84cc16'],
};

const GENDER_SEGS = [
  { key: 'female', label: '여', color: C.female },
  { key: 'male', label: '남', color: C.male },
  { key: 'unknown', label: '없음', color: C.unknown },
] as const;

// 집계 기준 = path를 앞에서 depth개 단계로 묶는다. 가장 깊은 단계(isLeafLevel)는 leaf 이름으로 표시.
function getGroupKey(path: string, depth: number, isLeafLevel: boolean): string {
  const parts = path.split('/').filter(Boolean);
  if (parts.length === 0) return '기타';
  if (isLeafLevel) return parts[parts.length - 1] || path;
  return parts.slice(0, depth).join(' > ') || '기타';
}

// ── 공통 프레젠테이션 컴포넌트 ────────────────────────────────────

function Card({ icon, title, subtitle, right, children, className = '' }: {
  icon?: string; title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={`glass-card p-5 ${className}`}>
      <div className="flex items-start justify-between mb-4 gap-2">
        <div>
          <h2 className="text-lg font-semibold text-surface-800 dark:text-surface-200">{icon && <span className="mr-1.5">{icon}</span>}{title}</h2>
          {subtitle && <p className="text-xs text-surface-400 dark:text-surface-500 mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

function StatCard({ label, value, unit, icon, color, sub }: {
  label: string; value: number | string; unit: string; icon: string; color: 'blue' | 'green' | 'purple' | 'orange' | 'pink'; sub?: string;
}) {
  const colorMap: Record<string, string> = {
    blue: 'from-blue-50 to-blue-100 border-blue-200 dark:from-blue-950/50 dark:to-blue-900/30 dark:border-blue-800/50',
    green: 'from-emerald-50 to-emerald-100 border-emerald-200 dark:from-emerald-950/50 dark:to-emerald-900/30 dark:border-emerald-800/50',
    purple: 'from-purple-50 to-purple-100 border-purple-200 dark:from-purple-950/50 dark:to-purple-900/30 dark:border-purple-800/50',
    orange: 'from-orange-50 to-orange-100 border-orange-200 dark:from-orange-950/50 dark:to-orange-900/30 dark:border-orange-800/50',
    pink: 'from-pink-50 to-pink-100 border-pink-200 dark:from-pink-950/50 dark:to-pink-900/30 dark:border-pink-800/50',
  };
  return (
    <div className={`rounded-2xl border p-4 bg-gradient-to-br ${colorMap[color]}`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-surface-500 dark:text-surface-400">{label}</span>
        <span className="text-lg">{icon}</span>
      </div>
      <p className="text-2xl font-bold text-surface-800 dark:text-surface-100 tabular-nums">
        {typeof value === 'number' ? value.toLocaleString() : value}
        <span className="text-sm font-normal text-surface-400 ml-1">{unit}</span>
      </p>
      {sub && <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">{sub}</p>}
    </div>
  );
}

function DonutTooltip({ active, payload }: { active?: boolean; payload?: Array<{ name?: string; value?: number; payload?: { color?: string } }> }) {
  if (!active || !payload?.length) return null;
  const p = payload[0];
  return (
    <div className="rounded-xl border border-surface-200 dark:border-surface-700 bg-white/95 dark:bg-surface-800/95 px-3 py-2 shadow-lg text-xs">
      <span className="text-surface-700 dark:text-surface-200">{p.name}: <b>{(p.value ?? 0).toLocaleString()}명</b></span>
    </div>
  );
}

// 도넛 + 우측 범례 (중앙 라벨)
function DonutWithLegend({ data, centerLabel = '계', unit = '명' }: {
  data: Array<{ name: string; value: number; color: string }>;
  centerLabel?: string;
  unit?: string;
}) {
  const filtered = data.filter((d) => d.value > 0);
  const total = filtered.reduce((s, d) => s + d.value, 0);
  if (total === 0) return <div className="flex items-center justify-center py-12 text-surface-400">데이터가 없습니다.</div>;
  return (
    <div className="flex items-center justify-center gap-6 flex-wrap">
      <div className="relative shrink-0">
        <ResponsiveContainer width={180} height={180}>
          <PieChart>
            <Pie data={filtered} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={80} paddingAngle={3} startAngle={90} endAngle={-270} stroke="none">
              {filtered.map((d, i) => <Cell key={i} fill={d.color} />)}
            </Pie>
            <Tooltip content={<DonutTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-2xl font-bold text-surface-800 dark:text-surface-100 tabular-nums">{total.toLocaleString()}</span>
          <span className="text-xs text-surface-400 dark:text-surface-500">{centerLabel}</span>
        </div>
      </div>
      <div className="space-y-2.5 min-w-[140px] max-h-[200px] overflow-y-auto pr-1">
        {filtered.map((d, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
            <span className="text-sm text-surface-600 dark:text-surface-300">{d.name}</span>
            <span className="text-sm font-bold text-surface-800 dark:text-surface-100 ml-auto tabular-nums">{d.value.toLocaleString()}{unit}</span>
            <span className="text-[11px] text-surface-400 dark:text-surface-500 w-10 text-right tabular-nums">{((d.value / total) * 100).toFixed(1)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// 성별 누적 세그먼트 막대 리스트 (여/남/없음)
function GenderBarList({ items }: { items: Array<GenderBand & { label: string }> }) {
  const rows = items.filter((i) => i.total > 0);
  const max = Math.max(...rows.map((i) => i.total), 1);
  if (rows.length === 0) return <div className="flex items-center justify-center py-12 text-surface-400">데이터가 없습니다.</div>;
  return (
    <div>
      <div className="flex gap-4 mb-3">
        {GENDER_SEGS.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5 text-xs text-surface-500 dark:text-surface-400">
            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />{s.label}
          </span>
        ))}
      </div>
      <div className="space-y-2.5">
        {rows.map((it) => (
          <div key={it.label}>
            <div className="flex items-center justify-between mb-1 gap-2">
              <span className="text-sm text-surface-600 dark:text-surface-300">{it.label}</span>
              <span className="flex items-baseline gap-2 tabular-nums">
                {/* 성별 수는 막대에 마우스를 올려야 보였다 — 종이로 옮겨 적거나 보고서에
                    넣을 때 숫자가 바로 보여야 한다. */}
                {GENDER_SEGS.map((sg) => (it[sg.key] ? (
                  <span key={sg.key} className="text-xs text-surface-500 dark:text-surface-400">
                    <span className="inline-block w-1.5 h-1.5 rounded-full mr-1 align-middle" style={{ backgroundColor: sg.color }} />
                    {sg.label} {it[sg.key].toLocaleString()}
                  </span>
                ) : null))}
                <span className="text-sm font-semibold text-surface-800 dark:text-surface-100">{it.total.toLocaleString()}</span>
              </span>
            </div>
            <div className="h-5 bg-surface-100 dark:bg-surface-700 rounded-full overflow-hidden">
              <div className="h-full flex rounded-full overflow-hidden transition-all duration-500" style={{ width: `${(it.total / max) * 100}%` }}>
                {GENDER_SEGS.map((s) => {
                  const v = it[s.key];
                  if (!v) return null;
                  return <div key={s.key} style={{ width: `${(v / it.total) * 100}%`, backgroundColor: s.color }} title={`${s.label} ${v}명`} />;
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// 단색 랭킹 프로그레스바 리스트
function ProgressList({ items, unit = '명' }: { items: Array<{ label: string; value: number }>; unit?: string }) {
  const rows = items.filter((i) => i.value > 0);
  const max = Math.max(...rows.map((i) => i.value), 1);
  if (rows.length === 0) return <div className="flex items-center justify-center py-12 text-surface-400">데이터가 없습니다.</div>;
  return (
    <div className="space-y-2.5">
      {rows.map((it, i) => (
        <div key={it.label}>
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm text-surface-600 dark:text-surface-300">{it.label}</span>
            <span className="text-sm font-semibold text-surface-800 dark:text-surface-100 tabular-nums">{it.value.toLocaleString()}{unit}</span>
          </div>
          <div className="h-5 bg-surface-100 dark:bg-surface-700 rounded-full overflow-hidden">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(it.value / max) * 100}%`, backgroundColor: C.palette[i % C.palette.length] }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function donutFromBands<T extends GenderBand>(bands: T[], nameOf: (b: T) => string) {
  return bands.map((b, i) => ({ name: nameOf(b), value: b.total, color: C.palette[i % C.palette.length] }));
}

// 기관 추가 필드 분포 카드들 (성별 누적 막대). 분석 대상 필드가 없으면 렌더 안 함.
function ExtraFieldCards({ extra }: { extra: ExtraFieldStat[] }) {
  if (!extra || extra.length === 0) return null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {extra.map((f) => (
        <Card key={f.key} icon="🏷️" title={f.label} subtitle="기관 추가 필드 · 성별 구성">
          <GenderBarList items={f.items.map((it) => ({ ...it, label: it.value }))} />
        </Card>
      ))}
    </div>
  );
}

// ── 메인 ─────────────────────────────────────────────────────────

export default function GraphStatsTab({ tree, startDate, endDate, expanded, onToggle, levelLabels, onExportScopeChange }: Props) {
  const [subTab, setSubTab] = useState<SubTab>('performance');

  return (
    <div className="flex flex-col flex-1 overflow-hidden bg-surface-100 dark:bg-surface-950">
      <div className="px-4 pt-4 shrink-0">
        <div className="inline-flex gap-1 p-1 bg-surface-200/70 dark:bg-surface-800 rounded-xl">
          <PillTab active={subTab === 'performance'} onClick={() => setSubTab('performance')}>📈 실적 통계</PillTab>
          <PillTab active={subTab === 'member'} onClick={() => setSubTab('member')}>👥 회원 통계</PillTab>
        </div>
      </div>

      {subTab === 'performance'
        ? <PerformanceGraphs tree={tree} startDate={startDate} endDate={endDate} expanded={expanded} onToggle={onToggle} levelLabels={levelLabels} onExportScopeChange={onExportScopeChange} />
        : <MemberGraphs />}
    </div>
  );
}

function PillTab({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-5 py-2 text-sm font-semibold rounded-lg transition-all ${
        active
          ? 'bg-white dark:bg-surface-700 text-primary-600 dark:text-primary-400 shadow-sm'
          : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-200'
      }`}
    >
      {children}
    </button>
  );
}

function GroupLevelButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
        active
          ? 'bg-white dark:bg-surface-700 text-primary-600 dark:text-primary-400 shadow-sm'
          : 'text-surface-500 dark:text-surface-400 hover:text-surface-700 dark:hover:text-surface-300'
      }`}
    >
      {children}
    </button>
  );
}

// ── 실적 통계 ─────────────────────────────────────────────────────

function PerformanceGraphs({ tree, startDate, endDate, expanded, onToggle, levelLabels, onExportScopeChange }: Props) {
  const { user } = useAuth();
  const maxLevel = Math.max(1, levelLabels.length);
  const [data, setData] = useState<PerformanceOverview | null>(null);
  const [loading, setLoading] = useState(false);
  // 첫 조회가 성공했는지. 기간·사업을 만질 때마다 알리지 않기 위해 따로 둔다.
  const [loadedOnce, setLoadedOnce] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [onlyMine, setOnlyMine] = useState(false);
  // 집계 깊이(1..maxLevel). 기본은 3단계(또는 그보다 얕으면 최하위).
  const [groupDepth, setGroupDepth] = useState<number>(Math.min(3, maxLevel));
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // 정책 단계 수가 바뀌면 깊이를 [1, maxLevel]로 보정.
  useEffect(() => {
    setGroupDepth((d) => Math.min(Math.max(1, d), maxLevel));
  }, [maxLevel]);

  const isLeafLevel = groupDepth >= maxLevel;

  const myLeafIds = useMemo(() => {
    if (!user?.uid) return new Set<string>();
    const all = collectAllLeaves(tree);
    return new Set(all.filter((n) => n.assignedUserIds.includes(user.uid)).map((n) => n.id));
  }, [tree, user?.uid]);

  useEffect(() => {
    if (onlyMine) setCheckedIds(new Set(myLeafIds));
    else setCheckedIds(new Set());
  }, [onlyMine, myLeafIds]);

  const checkedIdsKey = useMemo(() => [...checkedIds].sort().join(','), [checkedIds]);
  // 하위가 모두 체크된 분류는 분류 id 하나로 줄여 보낸다(주소 길이 한도).
  const requestIds = useMemo(
    () => (checkedIds.size > 0 ? compressCheckedIds(tree, checkedIds) : undefined),
    [tree, checkedIds],
  );
  useExportScopeReport(tree, requestIds, onExportScopeChange);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const ids = requestIds;
    getPerformanceOverview({ from: startDate, to: endDate, categoryIds: ids })
      .then((res) => { if (!cancelled) { setData(res); setLoadedOnce(true); } })
      // 무엇 때문에 실패했는지 서버가 말해 준 것을 그대로 띄운다.
      // 예전에는 한 문장으로 뭉개서, 가끔 뜬다는 제보가 와도 원인을 좁힐 수 없었다.
      .catch((err) => {
        if (!cancelled) toast.error(getApiErrorMessage(err, '실적 통계를 불러오지 못했습니다.'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, checkedIdsKey]);

  /**
   * 그래프는 recharts(≈374KB)를 내려받은 뒤에 그려지기 시작해, 다른 탭보다 눈에 띄게
   * 기다린다. 기다린 끝이 빈 화면일 때 실패인지 자료가 없는 건지 알 수 있어야 한다.
   *
   * 화면 키를 분류별·나이대별과 따로 둔다 — 같은 키로 묶으면 통계 화면에 들어오며
   * 이미 한 번 알렸으므로, 정작 기다리는 이 탭에서는 아무 말도 안 나온다.
   * 탭 안에서 기간·사업을 만질 때는 다시 알리지 않는다(useLoadNotice).
   */
  useLoadNotice('statistics-graph', loadedOnce, '그래프 통계를 불러왔습니다.');

  const handleCheck = (id: string, checked: boolean) => {
    setCheckedIds((prev) => { const n = new Set(prev); if (checked) n.add(id); else n.delete(id); return n; });
    if (onlyMine) setOnlyMine(false);
  };
  const handleCheckSubtree = (node: CategoryTreeItem, checked: boolean) => {
    const leaves = collectLeaves(node);
    setCheckedIds((prev) => { const n = new Set(prev); for (const l of leaves) { if (checked) n.add(l.id); else n.delete(l.id); } return n; });
    if (onlyMine) setOnlyMine(false);
  };
  const handleClearAll = () => { setCheckedIds(new Set()); setOnlyMine(false); };
  const handleSelectAll = () => { setCheckedIds(new Set(collectAllLeaves(tree).map((n) => n.id))); setOnlyMine(false); };

  // 분포 그래프의 기준. 실인원은 서버가 사람마다 한 번씩 다시 센 값(unique)을 쓴다.
  const [basis, setBasis] = useState<'total' | 'unique'>('total');
  const dist = basis === 'unique' && data?.unique ? data.unique : data;
  const distSub = basis === 'unique' && data?.unique ? '개인 실인원 기준 · 단체 제외' : '개별 연인원 기준';
  const distWord = basis === 'unique' && data?.unique ? '개인 실인원' : '개별 연인원';

  const b = dist?.breakdown;
  // 예전 서버 응답에는 미지정 칸이 없다(그때는 무료에 섞여 온다).
  const unset = useMemo(() => {
    const male = b?.unsetMale ?? 0, female = b?.unsetFemale ?? 0, unknown = b?.unsetUnknown ?? 0;
    return { male, female, unknown, total: male + female + unknown };
  }, [b]);
  const genderDonut = useMemo(() => {
    if (!b) return [];
    return [
      { name: '여성', value: b.paidFemale + b.freeFemale + unset.female, color: C.female },
      { name: '남성', value: b.paidMale + b.freeMale + unset.male, color: C.male },
      { name: '없음', value: b.paidUnknown + b.freeUnknown + unset.unknown, color: C.unknown },
    ];
  }, [b, unset]);

  const paidDonut = useMemo(() => {
    if (!b) return [];
    return [
      { name: '무료', value: b.freeMale + b.freeFemale + b.freeUnknown, color: C.free },
      { name: '유료', value: b.paidMale + b.paidFemale + b.paidUnknown, color: C.paid },
      ...(unset.total > 0 ? [{ name: '미지정', value: unset.total, color: C.unknown }] : []),
    ];
  }, [b, unset]);

  const paidGenderBars = useMemo<Array<GenderBand & { label: string }>>(() => {
    if (!b) return [];
    return [
      { label: '무료', male: b.freeMale, female: b.freeFemale, unknown: b.freeUnknown, total: b.freeMale + b.freeFemale + b.freeUnknown },
      { label: '유료', male: b.paidMale, female: b.paidFemale, unknown: b.paidUnknown, total: b.paidMale + b.paidFemale + b.paidUnknown },
      ...(unset.total > 0 ? [{ label: '미지정', ...unset }] : []),
    ];
  }, [b, unset]);

  const ageBars = useMemo<Array<GenderBand & { label: string }>>(() => dist ? dist.age.map((a) => ({ ...a, label: a.band })) : [], [dist]);
  const incomeBars = useMemo<Array<GenderBand & { label: string }>>(() => dist ? dist.income.map((a) => ({ ...a, label: a.name })) : [], [dist]);

  const categoryRows = useMemo(() => {
    if (!data) return [];
    // 서버가 단계별로 이름을 합쳐 준 행이 있으면 그대로 쓴다 — 같은 이름 기능이 부서마다
    // 따로 나오지 않고, 실인원이 합집합으로 세진다. 경로가 그 단계보다 얕으면 가장 깊은 단계.
    const depths = data.byDepth ? Object.keys(data.byDepth).map(Number) : [];
    if (depths.length > 0) {
      const d = Math.min(groupDepth, Math.max(...depths));
      return [...(data.byDepth![d] ?? [])];
    }
    // 예전 서버 응답 — 경로 앞부분으로 묶는다(실인원은 더해져 부풀 수 있다).
    const map = new Map<string, { name: string; total: number; unique: number }>();
    for (const c of data.byCategory) {
      const key = getGroupKey(c.path, groupDepth, isLeafLevel);
      const short = key.split(' > ').pop() || key;
      const e = map.get(key) ?? { name: short, total: 0, unique: 0 };
      e.total += c.total;
      e.unique += c.unique;
      map.set(key, e);
    }
    return [...map.values()].sort((a, b) => b.total - a.total);
  }, [data, groupDepth, isLeafLevel]);

  const grandTotal = useMemo(() => categoryRows.reduce((s, r) => s + r.total, 0), [categoryRows]);
  // 실인원 합계는 행을 더하지 않는다 — 두 사업에 온 사람이 두 번 세진다. 전체 실인원(합집합)을 쓴다.
  const grandUnique = useMemo(
    () => (data?.byDepth ? data.uniqueClients : categoryRows.reduce((s, r) => s + r.unique, 0)),
    [data, categoryRows],
  );
  // 지금 고른 집계 기준 이름 — 표 제목과 첫 칸에 쓴다.
  const groupLabel = levelLabels[groupDepth - 1] ?? `${groupDepth}단계`;

  const hasData = !!data && (data.individualTotal > 0 || data.aggregateTotal > 0 || data.byCategory.length > 0);

  return (
    <div className="flex flex-1 overflow-hidden">
      {/* 사이드바 */}
      <aside className={`border-r border-surface-200 dark:border-surface-700 overflow-y-auto bg-surface-50 dark:bg-surface-900 transition-all duration-300 shrink-0 ${
        isSidebarOpen ? 'w-72 p-3' : 'w-0 p-0 border-r-0 overflow-hidden'
      }`}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-surface-700 dark:text-surface-300">사업 선택</h2>
          <div className="flex items-center gap-2 shrink-0">
            {checkedIds.size > 0
              ? <button type="button" className="text-xs text-primary-600 dark:text-primary-400 hover:underline font-semibold" onClick={handleClearAll}>전체 해제</button>
              : <button type="button" className="text-xs text-primary-600 dark:text-primary-400 hover:underline font-semibold" onClick={handleSelectAll}>전체 선택</button>}
            <button type="button" onClick={() => setIsSidebarOpen(false)} className="p-1 rounded-lg hover:bg-surface-200 dark:hover:bg-surface-800 text-surface-400 hover:text-surface-600 transition-colors flex items-center justify-center shrink-0" title="사업 선택 접기">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m18.75 5.25-7.5 7.5 7.5 7.5m-6-15L5.25 12l7.5 7.5" />
              </svg>
            </button>
          </div>
        </div>

        {myLeafIds.size > 0 && (
          <label className="flex items-center gap-2 mb-3 px-2 py-1.5 rounded-lg bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800 cursor-pointer select-none whitespace-nowrap overflow-hidden">
            <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="w-3.5 h-3.5 rounded border-primary-400 text-primary-600 focus:ring-primary-500 accent-primary-600" />
            <span className="text-xs font-medium text-primary-700 dark:text-primary-300">내 담당 사업만</span>
            <span className="text-[10px] text-primary-500 dark:text-primary-400 ml-auto">{myLeafIds.size}개</span>
          </label>
        )}

        <div className="overflow-x-hidden">
          {tree.length === 0
            ? <p className="text-sm text-surface-500">등록된 사업이 없습니다.</p>
            : <CategoryTreeView nodes={tree} expanded={expanded} onToggle={onToggle} multiSelect checkedIds={checkedIds} onCheck={handleCheck} onCheckSubtree={handleCheckSubtree} />}
        </div>
      </aside>

      {/* 본문 */}
      <main className="flex-1 overflow-auto p-4 space-y-4">
        <div className="glass-card p-3 flex items-center gap-2 flex-wrap">
          {!isSidebarOpen && (
            <button type="button" onClick={() => setIsSidebarOpen(true)} className="mr-1 px-3 py-1.5 rounded-xl bg-primary-50 dark:bg-primary-950 text-primary-600 dark:text-primary-400 border border-primary-200 dark:border-primary-800 hover:bg-primary-100 dark:hover:bg-primary-900/40 transition-all flex items-center gap-1.5 font-semibold text-xs" title="사업 선택 펼치기">
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m5.25 4.5 7.5 7.5-7.5 7.5m6-15 7.5 7.5-7.5 7.5" />
              </svg>
              사업 선택
            </button>
          )}
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">📊 사업 분류 기준:</span>
          <div className="flex bg-surface-100 dark:bg-surface-950 p-0.5 rounded-xl border border-surface-200 dark:border-surface-800">
            {levelLabels.map((label, i) => (
              <GroupLevelButton
                key={i}
                active={groupDepth === i + 1}
                onClick={() => setGroupDepth(i + 1)}
              >
                {label}별
              </GroupLevelButton>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="text-surface-500 py-16 text-center">불러오는 중...</div>
        ) : !hasData ? (
          <div className="text-surface-500 py-16 text-center">선택한 기간·사업에 해당하는 실적이 없습니다.</div>
        ) : (
          <>
            {/* 집계 기준별 연인원·실인원 표 — 기준 버튼이 바꾸는 것은 이 표뿐이라,
                바뀐 것이 바로 보이도록 버튼 바로 아래에 둔다(예전엔 맨 아래라 바뀐 줄 몰랐다). */}
            <Card icon="📋" title={`${groupLabel}별 연인원 · 실인원`} subtitle={`집계 기준: ${groupLabel} · 같은 이름은 기관 전체에서 한 줄`}>
              <div className="overflow-auto max-h-[460px] rounded-xl border border-surface-200 dark:border-surface-700">
                <table className="min-w-full text-xs border-collapse">
                  <thead className="bg-surface-100 dark:bg-surface-800 sticky top-0 z-10 text-surface-600 dark:text-surface-300">
                    <tr>
                      <th className="px-3 py-2.5 text-left font-semibold">{groupLabel}</th>
                      <th className="px-3 py-2.5 text-right font-semibold">연인원</th>
                      <th className="px-3 py-2.5 text-right font-semibold">연인원 비율</th>
                      <th className="px-3 py-2.5 text-right font-semibold">실인원</th>
                      <th className="px-3 py-2.5 text-right font-semibold">실인원 비율</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
                    {categoryRows.map((row, i) => (
                      <tr key={i} className="hover:bg-surface-50 dark:hover:bg-surface-800/50">
                        <td className="px-3 py-2 text-surface-800 dark:text-surface-100 font-medium">{row.name}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-surface-700 dark:text-surface-200">{row.total.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-surface-400">{grandTotal > 0 ? ((row.total / grandTotal) * 100).toFixed(1) : '0.0'}%</td>
                        <td className="px-3 py-2 text-right tabular-nums text-surface-700 dark:text-surface-200">{row.unique.toLocaleString()}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-surface-400">{grandUnique > 0 ? ((row.unique / grandUnique) * 100).toFixed(1) : '0.0'}%</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-surface-100 dark:bg-surface-800 sticky bottom-0 font-semibold text-surface-800 dark:text-surface-100">
                    <tr>
                      <td className="px-3 py-2.5">합계</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{grandTotal.toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">100%</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{grandUnique.toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">100%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Card>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard label="실인원" value={data!.uniqueClients} unit="명" icon="🧍" color="blue" sub="중복 제외 고유 이용자·단체" />
              <StatCard label="개별 연인원" value={data!.individualTotal} unit="명" icon="📊" color="green" sub="개별·출석 실적 합" />
              <StatCard label="대량 연인원" value={data!.aggregateTotal} unit="명" icon="📣" color="orange" sub="집계·단체 실적 합" />
            </div>

            {/* 분포 기준 전환 — 예전 서버 응답(unique 없음)이면 연인원만 있으므로 감춘다. */}
            {data!.unique && (
              <div className="glass-card p-3 flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">📈 아래 분포 기준:</span>
                <div className="flex bg-surface-100 dark:bg-surface-950 p-0.5 rounded-xl border border-surface-200 dark:border-surface-800">
                  <GroupLevelButton active={basis === 'total'} onClick={() => setBasis('total')}>연인원 기준</GroupLevelButton>
                  <GroupLevelButton active={basis === 'unique'} onClick={() => setBasis('unique')}>실인원 기준</GroupLevelButton>
                </div>
                {basis === 'unique' && (
                  <span className="text-xs text-surface-500 dark:text-surface-400">
                    한 사람을 한 번씩 셉니다(개인 {data!.unique.persons.toLocaleString()}명, 단체 제외). 유료·무료{unset.total > 0 ? '·미지정' : ''} 여러 칸에 해당하는 사람은 칸마다 셉니다.
                  </span>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card icon="🧑‍🤝‍🧑" title="성별 분포" subtitle={distSub}><DonutWithLegend data={genderDonut} /></Card>
              <Card icon="💳" title="유료 / 무료 분포" subtitle={distSub}><DonutWithLegend data={paidDonut} /></Card>

              <Card icon="🎂" title="나이대별 인원" subtitle={`${distWord} · 성별 구성`}><GenderBarList items={ageBars} /></Card>
              <Card icon="💰" title="소득구분별 인원" subtitle={`${distWord} · 성별 구성`}><GenderBarList items={incomeBars} /></Card>
            </div>

            <Card icon="💳" title="유료 / 무료 × 성별" subtitle={distWord}>
              <GenderBarList items={paidGenderBars} />
            </Card>

            {/* 기관 추가 필드 분포 (고른 기준) */}
            <ExtraFieldCards extra={dist!.extra} />
          </>
        )}
      </main>
    </div>
  );
}

// ── 회원 통계 ─────────────────────────────────────────────────────

function MemberGraphs() {
  const [data, setData] = useState<MemberStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getMemberStats()
      .then((res) => { if (!cancelled) { setData(res); setLoadedOnce(true); } })
      // 무엇 때문에 실패했는지 서버가 말해 준 것을 그대로 띄운다(실적 쪽과 같은 방식).
      .catch((err) => {
        if (!cancelled) toast.error(getApiErrorMessage(err, '회원 통계를 불러오지 못했습니다.'));
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  /**
   * 화면 키를 실적 쪽과 따로 둔다.
   *
   * 이 탭이 세는 것은 실적이 아니라 **등록 이용자 분포**이고, 기관 전체 이용자를
   * 훑는 별도의 조회다(서버 상한 5만 명). 실적 쪽 키로 묶으면 통계 화면에 들어오며
   * 이미 알렸으므로 여기서는 아무 말도 안 나온다.
   * 두 서브탭을 오가도 다시 알리지 않는다 — 기록은 통계 화면을 떠날 때 지워진다.
   */
  useLoadNotice('statistics-member', loadedOnce, '회원 통계를 불러왔습니다.');

  const genderDonut = useMemo(() => {
    if (!data) return [];
    return [
      { name: '여성', value: data.gender.female, color: C.female },
      { name: '남성', value: data.gender.male, color: C.male },
      { name: '없음', value: data.gender.unknown, color: C.unknown },
    ];
  }, [data]);

  const incomeDonut = useMemo(() => data ? donutFromBands(data.income, (a) => a.name) : [], [data]);
  const ageBars = useMemo<Array<GenderBand & { label: string }>>(() => data ? data.age.map((a) => ({ ...a, label: a.band })) : [], [data]);
  const incomeBars = useMemo<Array<GenderBand & { label: string }>>(() => data ? data.income.map((a) => ({ ...a, label: a.name })) : [], [data]);
  const districtItems = useMemo(() => data ? data.district.slice(0, 15).map((d) => ({ label: d.name, value: d.count })) : [], [data]);

  if (loading) return <div className="flex-1 text-surface-500 py-16 text-center">불러오는 중...</div>;
  if (!data || data.total === 0) return <div className="flex-1 text-surface-500 py-16 text-center">등록된 회원이 없습니다.</div>;

  return (
    <main className="flex-1 overflow-auto p-4 space-y-4">
      {/* 화면 위 기간 칸은 이 서브탭에 쓰이지 않는다. 그런데 칸이 그대로 보여서 전체 회원수를
          그 기간의 실인원과 비교하고 "숫자가 안 맞는다"는 문의가 왔다(2026-12). */}
      <p
        role="note"
        className="rounded-xl border border-primary-200 dark:border-primary-800 bg-primary-50 dark:bg-primary-950/40 px-4 py-3 text-sm text-surface-700 dark:text-surface-300"
      >
        ℹ️ 회원 통계는 위의 기간과 관계없이 <strong className="font-semibold">지금 기관에 등록된 이용자 전체</strong>를 셉니다.
        실적 통계의 <strong className="font-semibold">실인원</strong>은 선택한 기간·사업에서 실제로 실적이 있는 이용자·단체만 세므로, 두 숫자는 다를 수 있습니다.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="전체 회원수" value={data.total} unit="명" icon="👥" color="blue" sub="기간 무관 · 등록된 전체 이용자" />
        <StatCard label="남성" value={data.gender.male} unit="명" icon="👨" color="purple" />
        <StatCard label="여성" value={data.gender.female} unit="명" icon="👩" color="pink" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card icon="🧑‍🤝‍🧑" title="전체회원 남/여 비율"><DonutWithLegend data={genderDonut} /></Card>
        <Card icon="💰" title="전체회원 소득구분 비율"><DonutWithLegend data={incomeDonut} /></Card>

        <Card icon="🎂" title="나이대별 인원" subtitle="성별 구성"><GenderBarList items={ageBars} /></Card>
        <Card icon="💰" title="소득구분별 인원" subtitle="성별 구성"><GenderBarList items={incomeBars} /></Card>
      </div>

      <Card icon="📍" title="행정동별 회원수" subtitle={`상위 ${districtItems.length}개`}>
        <ProgressList items={districtItems} unit="명" />
      </Card>

      {/* 기관 추가 필드 분포 */}
      <ExtraFieldCards extra={data.extra} />
    </main>
  );
}
