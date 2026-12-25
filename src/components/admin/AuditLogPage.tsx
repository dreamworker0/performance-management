/**
 * 감사 로그 — 기관 관리자만 보는 고위험 행위 기록.
 *
 * 서버는 진작 기록을 쌓고 있었는데(auditLogService) 볼 방법이 없었다.
 * 특히 실적 엑셀 내보내기는 이용자 이름·이용자번호가 함께 나가는 행위라,
 * 누가 언제 무슨 사유로 내려받았는지가 여기서 보여야 의미가 있다.
 *
 * 읽기 전용이다 — 지우거나 고치는 버튼을 두지 않는다(append-only).
 *
 * 탭이 두 개다. 고위험 행위(이 파일)와 실적 변경 이력(PerformanceChangeLogPanel).
 * 실적 입력·수정은 하루 수십~수백 건이라 한 목록에 섞으면 고위험 기록이 묻힌다.
 */
import { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getAuditLogs,
  AUDIT_ACTION_LABEL,
  type AuditActionKey,
  type AuditLogListResult,
} from '../../lib/api/auditLogs';
import { useAsyncData } from '../../hooks/useAsyncData';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import ListStateView from '../common/ListStateView';
import PerformanceChangeLogPanel from './PerformanceChangeLogPanel';

const PAGE_SIZE = 50;

/** metadata에서 사람이 읽을 부분만 뽑는다. 사유가 있으면 그것이 먼저다. */
function describe(row: AuditLogListResult['rows'][number]): string {
  const meta = (row.metadata ?? {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof meta.reason === 'string' && meta.reason.trim()) parts.push(meta.reason.trim());
  if (typeof meta.from === 'string' && typeof meta.to === 'string') parts.push(`${meta.from} ~ ${meta.to}`);
  if (meta.scope === 'client') parts.push('이용자 1명 범위');
  if (meta.scope === 'category') parts.push('사업 범위');
  if (row.action === 'NOTICE_DELETE') {
    if (typeof meta.sentAt === 'string') parts.push(`${new Date(meta.sentAt).toLocaleString('ko-KR')}에 보낸 공지`);
    if (typeof meta.recipientCount === 'number') parts.push(`받은 사람 ${meta.recipientCount}명`);
    if (typeof meta.sentByActor === 'boolean') parts.push(meta.sentByActor ? '본인이 보냄' : '다른 사람이 보냄');
  }
  return parts.join(' · ');
}

type AuditTab = 'risk' | 'changes';

const TABS: Array<{ key: AuditTab; label: string }> = [
  { key: 'risk', label: '고위험 행위' },
  { key: 'changes', label: '실적 변경 이력' },
];

export default function AuditLogPage() {
  const [tab, setTab] = useState<AuditTab>('risk');

  return (
    <div className="w-full animate-fade-in">
      <h1 className="text-2xl font-bold text-surface-900 dark:text-surface-100 mb-3">감사 로그</h1>

      <div role="tablist" aria-label="감사 로그 종류" className="flex gap-1 border-b border-surface-200 dark:border-surface-700 mb-4">
        {TABS.map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`audit-tab-${t.key}`}
              aria-selected={active}
              aria-controls={`audit-panel-${t.key}`}
              onClick={() => setTab(t.key)}
              className={`min-h-12 px-4 text-sm font-semibold border-b-2 -mb-px transition-colors ${
                active
                  ? 'border-primary-600 text-primary-700 dark:border-primary-400 dark:text-primary-300'
                  : 'border-transparent text-surface-500 hover:text-surface-800 dark:text-surface-400 dark:hover:text-surface-200'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`audit-panel-${tab}`} aria-labelledby={`audit-tab-${tab}`}>
        {tab === 'risk' ? <HighRiskAuditPanel /> : <PerformanceChangeLogPanel />}
      </div>
    </div>
  );
}

/** 고위험 행위 탭 — 내보내기·일괄 삭제·권한 변경 등. */
function HighRiskAuditPanel() {
  const [action, setAction] = useState<AuditActionKey | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);

  const load = useCallback(
    () => getAuditLogs({ action, from, to, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    [action, from, to, page],
  );
  const { data, loading, error } = useAsyncData(load, {
    onError: (err) => toast.error(getApiErrorMessage(err, '감사 로그를 불러오지 못했습니다.')),
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const lastPage = useMemo(() => Math.max(0, Math.ceil(total / PAGE_SIZE) - 1), [total]);

  return (
    <div>
      <p className="text-sm text-surface-500 dark:text-surface-400 mb-4">
        내보내기·일괄 삭제·권한 변경처럼 되돌리기 어렵거나 개인정보가 밖으로 나가는 행위의 기록입니다.
      </p>

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">행위</span>
          <select
            value={action}
            onChange={(e) => { setAction(e.target.value as AuditActionKey | ''); setPage(0); }}
            aria-label="행위"
            className="px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          >
            <option value="">전체</option>
            {(Object.keys(AUDIT_ACTION_LABEL) as AuditActionKey[]).map((key) => (
              <option key={key} value={key}>{AUDIT_ACTION_LABEL[key]}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">시작일</span>
          <input
            type="date"
            value={from}
            onChange={(e) => { setFrom(e.target.value); setPage(0); }}
            aria-label="시작일"
            className="px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">종료일</span>
          <input
            type="date"
            value={to}
            onChange={(e) => { setTo(e.target.value); setPage(0); }}
            aria-label="종료일"
            className="px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100"
          />
        </label>
        <p className="text-xs text-surface-500 dark:text-surface-400 pb-2">전체 {total.toLocaleString('ko-KR')}건</p>
      </div>

      <ListStateView
        loading={loading}
        error={error ? '감사 로그를 불러오지 못했습니다.' : null}
        isEmpty={rows.length === 0}
        emptyMessage="해당하는 기록이 없습니다."
      >
        <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-700">
          <table className="min-w-full text-sm border-collapse">
            <thead className="bg-surface-50 dark:bg-surface-800 text-surface-600 dark:text-surface-300">
              <tr>
                <th className="px-3 py-2 text-left font-semibold w-44">시각</th>
                <th className="px-3 py-2 text-left font-semibold w-40">행위</th>
                <th className="px-3 py-2 text-left font-semibold w-36">행위자</th>
                <th className="px-3 py-2 text-right font-semibold w-20">건수</th>
                <th className="px-3 py-2 text-left font-semibold">사유·범위</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
              {rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-50 dark:hover:bg-surface-800/50">
                  <td className="px-3 py-2 text-surface-700 dark:text-surface-300 tabular-nums">
                    {new Date(row.createdAt).toLocaleString('ko-KR')}
                  </td>
                  <td className="px-3 py-2 text-surface-900 dark:text-surface-100">
                    {AUDIT_ACTION_LABEL[row.action] ?? row.action}
                  </td>
                  <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
                    <div>{row.actorName ?? row.actorEmail ?? row.actorUid}</div>
                    {row.ipAddress && (
                      <div className="text-xs text-surface-500 dark:text-surface-400 tabular-nums">{row.ipAddress}</div>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-surface-700 dark:text-surface-300">
                    {row.targetCount ?? '-'}
                  </td>
                  <td className="px-3 py-2 text-surface-700 dark:text-surface-300 break-words">
                    {describe(row) || <span className="text-surface-400">-</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ListStateView>

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            disabled={page === 0}
            className="px-3 py-1.5 text-sm rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 disabled:opacity-40"
          >
            이전
          </button>
          <span className="text-sm text-surface-600 dark:text-surface-400 tabular-nums">
            {page + 1} / {lastPage + 1}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
            disabled={page >= lastPage}
            className="px-3 py-1.5 text-sm rounded border border-surface-300 dark:border-surface-600 text-surface-700 dark:text-surface-200 disabled:opacity-40"
          >
            다음
          </button>
        </div>
      )}
    </div>
  );
}
