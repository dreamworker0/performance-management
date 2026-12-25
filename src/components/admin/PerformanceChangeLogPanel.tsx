/**
 * 실적 변경 이력 탭 — 감사 로그 페이지 안에서 실적 입력·수정·삭제 기록을 보여준다.
 *
 * 2026-10-05 이전에는 실적을 고치거나 지워도 흔적이 남지 않아 "이 실적 누가 지웠지?"에
 * 답할 수 없었다. 고위험 행위(감사 로그)와 섞으면 하루 수십~수백 건의 입력 기록에
 * 고위험 기록이 묻히므로 탭을 나눈다.
 *
 * 읽기 전용이다 — 되돌리거나 지우는 버튼을 두지 않는다(append-only).
 */
import { useCallback, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import {
  getPerformanceChanges,
  PERFORMANCE_CHANGE_LABEL,
  PERFORMANCE_CHANGE_SOURCE_LABEL,
  type PerformanceChangeAction,
  type PerformanceChangeRow,
} from '../../lib/api/auditLogs';
import { RECORD_TYPE_LABEL, type RecordType } from '../../types/performance';
import { useAsyncData } from '../../hooks/useAsyncData';
import { getApiErrorMessage } from '../../lib/api/errorMessage';
import ListStateView from '../common/ListStateView';

const PAGE_SIZE = 50;

const ACTION_BADGE: Record<PerformanceChangeAction, string> = {
  CREATE: 'badge-success',
  UPDATE: 'badge-primary',
  DELETE: 'badge-danger',
};

const FIELD_LABEL: Record<string, string> = {
  categoryId: '사업',
  date: '날짜',
  session: '회차',
  isPaid: '유료/무료',
  note: '메모',
  headCount: '인원',
  freeMaleCount: '무료 남',
  freeFemaleCount: '무료 여',
  paidMaleCount: '유료 남',
  paidFemaleCount: '유료 여',
  freeUnknownCount: '무료 미상',
  paidUnknownCount: '유료 미상',
  extraValues: '추가 항목',
};

/** 값 자체를 보여주면 의미가 없는 필드(id·객체) — "변경"으로만 적는다. */
const VALUE_OPAQUE_FIELDS = new Set(['categoryId', 'extraValues']);

function formatValue(field: string, value: unknown): string {
  if (field === 'isPaid') return value === true ? '유료' : value === false ? '무료' : '미지정';
  if (value === null || value === undefined || value === '') return '없음';
  return String(value);
}

/** changes 를 "회차 1→2 · 메모 변경" 같은 한 줄로 만든다. */
function describeChanges(changes: PerformanceChangeRow['changes']): string {
  if (!changes) return '';
  return Object.entries(changes)
    .map(([field, c]) => {
      const label = FIELD_LABEL[field] ?? field;
      if (c.changed || VALUE_OPAQUE_FIELDS.has(field)) return `${label} 변경`;
      if ('from' in c) return `${label} ${formatValue(field, c.from)} → ${formatValue(field, c.to)}`;
      return `${label} → ${formatValue(field, c.to)}`;
    })
    .join(' · ');
}

/**
 * 사업 삭제는 그 사업의 이미 삭제된 실적을 영구 정리한다(활성 실적이 있으면 삭제가 막힌다).
 * 건수 칸의 숫자가 무엇인지 헷갈리지 않게 문장으로 풀어 준다.
 */
function describeDetail(row: PerformanceChangeRow): string {
  if (row.source === 'category-delete') {
    return row.recordCount > 0
      ? `이미 삭제된 실적 ${row.recordCount.toLocaleString('ko-KR')}건 영구 정리`
      : '정리한 실적 없음';
  }
  // 분류 이동은 실적이 사업과 함께 옮겨진다 — 경로 변화와 함께 옮겨진 건수를 한 줄로.
  if (row.source === 'category-move') {
    const path = row.changes?.path;
    const route = path && 'from' in path ? `${String(path.from)} → ${String(path.to)}` : '분류 변경';
    return row.recordCount > 0
      ? `${route} · 실적 ${row.recordCount.toLocaleString('ko-KR')}건 함께 이동`
      : `${route} · 함께 옮긴 실적 없음`;
  }
  return describeChanges(row.changes);
}

/** 어떤 실적이었나 — 유형·사업·실적 날짜·대상. 일괄 작업은 경로 이름만. */
function describeTarget(row: PerformanceChangeRow): string {
  const parts: string[] = [];
  if (row.recordId) {
    if (row.recordType) parts.push(RECORD_TYPE_LABEL[row.recordType as RecordType] ?? row.recordType);
    parts.push(row.categoryName ?? '삭제된 사업');
    if (row.recordDate) parts.push(row.recordDate);
    if (row.hasTarget) parts.push(row.targetName ?? '삭제된 대상');
  } else {
    parts.push(PERFORMANCE_CHANGE_SOURCE_LABEL[row.source] ?? row.source);
    if (row.categoryName) parts.push(row.categoryName);
  }
  return parts.join(' · ');
}

const inputClass =
  'px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100';

export default function PerformanceChangeLogPanel() {
  const [action, setAction] = useState<PerformanceChangeAction | ''>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);

  const load = useCallback(
    () => getPerformanceChanges({ action, from, to, limit: PAGE_SIZE, offset: page * PAGE_SIZE }),
    [action, from, to, page],
  );
  const { data, loading, error } = useAsyncData(load, {
    onError: (err) => toast.error(getApiErrorMessage(err, '실적 변경 이력을 불러오지 못했습니다.')),
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const lastPage = useMemo(() => Math.max(0, Math.ceil(total / PAGE_SIZE) - 1), [total]);

  return (
    <div>
      <p className="text-sm text-surface-500 dark:text-surface-400 mb-4">
        실적을 누가 언제 입력·수정·삭제했는지의 기록입니다. 일괄 작업은 한 줄로 묶어 건수를 보여줍니다.
      </p>

      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">구분</span>
          <select
            value={action}
            onChange={(e) => { setAction(e.target.value as PerformanceChangeAction | ''); setPage(0); }}
            aria-label="구분"
            className={inputClass}
          >
            <option value="">전체</option>
            {(Object.keys(PERFORMANCE_CHANGE_LABEL) as PerformanceChangeAction[]).map((key) => (
              <option key={key} value={key}>{PERFORMANCE_CHANGE_LABEL[key]}</option>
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
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-surface-500 dark:text-surface-400">종료일</span>
          <input
            type="date"
            value={to}
            onChange={(e) => { setTo(e.target.value); setPage(0); }}
            aria-label="종료일"
            className={inputClass}
          />
        </label>
        <p className="text-xs text-surface-500 dark:text-surface-400 pb-2">전체 {total.toLocaleString('ko-KR')}건</p>
      </div>

      <ListStateView
        loading={loading}
        error={error ? '실적 변경 이력을 불러오지 못했습니다.' : null}
        isEmpty={rows.length === 0}
        emptyMessage="해당하는 기록이 없습니다."
      >
        <div className="overflow-x-auto rounded-lg border border-surface-200 dark:border-surface-700">
          <table className="min-w-full text-sm border-collapse">
            <thead className="bg-surface-50 dark:bg-surface-800 text-surface-600 dark:text-surface-300">
              <tr>
                <th className="px-3 py-2 text-left font-semibold w-44">시각</th>
                <th className="px-3 py-2 text-left font-semibold w-28">구분</th>
                <th className="px-3 py-2 text-left font-semibold w-36">행위자</th>
                <th className="px-3 py-2 text-right font-semibold w-20">건수</th>
                <th className="px-3 py-2 text-left font-semibold">대상·변경 내용</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 dark:divide-surface-800">
              {rows.map((row) => {
                const changeText = describeDetail(row);
                return (
                  <tr key={row.id} className="hover:bg-surface-50 dark:hover:bg-surface-800/50">
                    <td className="px-3 py-2 text-surface-700 dark:text-surface-300 tabular-nums">
                      {new Date(row.createdAt).toLocaleString('ko-KR')}
                    </td>
                    <td className="px-3 py-2">
                      <span className={ACTION_BADGE[row.action]}>
                        {PERFORMANCE_CHANGE_LABEL[row.action] ?? row.action}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-surface-700 dark:text-surface-300">
                      <div>{row.actorName ?? row.actorEmail ?? row.actorUid}</div>
                      {row.ipAddress && (
                        <div className="text-xs text-surface-500 dark:text-surface-400 tabular-nums">{row.ipAddress}</div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-surface-700 dark:text-surface-300">
                      {row.recordCount.toLocaleString('ko-KR')}
                    </td>
                    <td className="px-3 py-2 text-surface-700 dark:text-surface-300 break-words">
                      <div>{describeTarget(row)}</div>
                      {changeText && (
                        <div className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">{changeText}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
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
