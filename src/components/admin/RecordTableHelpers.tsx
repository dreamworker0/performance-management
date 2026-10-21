import { GENDER_LABEL, computeAge } from '../../types/client';
import type { PerformanceRecord } from '../../types/performance';
import type { RecordSort, RecordSortKey } from './recordSort';

// 행 공통 클래스 + 선택 표시
function rowClass(selected: boolean | undefined): string {
  return `border-b border-surface-100 dark:border-surface-800 cursor-pointer transition-colors ${
    selected
      ? 'bg-primary-50/60 dark:bg-primary-950/30 hover:bg-primary-50 dark:hover:bg-primary-950/40'
      : 'hover:bg-surface-50 dark:hover:bg-surface-800/40'
  }`;
}

// ── 선택 체크박스 ───────────────────────────────────────────────
// 행 클릭(상세 열기)과 체크는 다른 동작이라 셀 전체에서 이벤트를 멈춘다.
export function SelectCell({
  checked,
  onToggle,
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <td className="px-3 py-2 w-10" onClick={(e) => e.stopPropagation()}>
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        aria-label={label}
        className="w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 cursor-pointer"
      />
    </td>
  );
}

/** 표 헤더의 전체 선택 체크박스. 일부만 선택된 상태는 indeterminate로 보여준다. */
export function SelectAllHeaderCell({
  allSelected,
  someSelected,
  onToggle,
  disabled,
}: {
  allSelected: boolean;
  someSelected: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  return (
    <th className="px-3 py-2 w-10">
      <input
        type="checkbox"
        checked={allSelected}
        ref={(el) => { if (el) el.indeterminate = !allSelected && someSelected; }}
        onChange={onToggle}
        disabled={disabled}
        aria-label="전체 선택"
        className="w-4 h-4 rounded border-surface-300 dark:border-surface-600 text-primary-600 focus:ring-primary-500 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      />
    </th>
  );
}

/**
 * 눌러서 정렬하는 열 머리글. 같은 머리글을 다시 누르면 방향이 바뀐다.
 *
 * 정렬 중인 열만 aria-sort를 단다 — 정렬 기준이 아닌 열에까지 'none'을 붙이면
 * 화면 낭독기가 열마다 "정렬 안 됨"을 읽어 정작 기준 열이 묻힌다.
 * 버튼은 셀을 꽉 채워 48px 터치 타겟(D16)을 확보한다.
 */
export function SortableHeaderCell({
  label,
  sortKey,
  sort,
  onSort,
  align = 'left',
}: {
  label: string;
  sortKey: RecordSortKey;
  sort: RecordSort;
  onSort: (key: RecordSortKey) => void;
  align?: 'left' | 'right';
}) {
  const active = sort.key === sortKey;
  return (
    <th
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
      className={`px-1 py-0 font-medium ${align === 'right' ? 'text-right' : ''}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title={`${label} 기준으로 정렬`}
        className={`inline-flex items-center gap-1 min-h-[48px] px-2 rounded whitespace-nowrap transition-colors hover:bg-surface-100 hover:text-surface-900 dark:hover:bg-surface-700/60 dark:hover:text-surface-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 ${
          active ? 'text-primary-700 dark:text-primary-300' : ''
        }`}
      >
        {label}
        <span
          aria-hidden="true"
          className={`text-[10px] ${active ? '' : 'text-surface-300 dark:text-surface-600'}`}
        >
          {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

// ── 공통 삭제 버튼 ───────────────────────────────────────────────
export function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDelete();
      }}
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
// 유료/무료 칸의 글자.
//
// 비어 있는 이유가 유형마다 다르다. 직원(STAFF) 실적에는 이용료 개념이 아예 없어서 비어 있고,
// 개별·출석·단체는 입력한 사람이 고르지 않아서 비어 있다. 둘 다 '-'로 찍으면
// 앞의 것이 "빠뜨린 칸"처럼 보인다.
// (인원·건수는 이 칸을 아예 쓰지 않는다 — 무료/유료 인원수를 이름 칸에 적는다.)
function paidCellLabel(record: PerformanceRecord): string {
  if (record.isPaid === true) return '유료';
  if (record.isPaid === false) return '무료';
  return record.recordType === 'STAFF' ? '해당 없음' : '-';
}

export function RecordRow({
  record,
  onDelete,
  onClick,
  selected,
  checked = false,
  onToggleSelect,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
  onClick?: () => void;
  selected?: boolean;
  checked?: boolean;
  onToggleSelect?: () => void;
}) {
  // 이름: 이용자/직원/단체 우선순위로 표시. 인원·건수는 유형 뱃지로 표시.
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

  const isPaidLabel = paidCellLabel(record);
  const isPaidClass =
    record.isPaid === true
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      : record.isPaid === false
        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
        : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400';

  return (
    <tr onClick={onClick} className={rowClass(selected)}>
      {onToggleSelect && (
        <SelectCell checked={checked} onToggle={onToggleSelect} label={`${record.date.slice(0, 10)} 실적 선택`} />
      )}
      <td className="px-3 py-2">
        {isAggregate ? (
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs px-1.5 py-0.5 rounded bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 font-medium">
              인원·건수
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

// ── 인원·건수 탭 전용 행 ──────────────────────────────────────────────
export function AggregateRow({
  record,
  onDelete,
  onClick,
  selected,
  checked = false,
  onToggleSelect,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
  onClick?: () => void;
  selected?: boolean;
  checked?: boolean;
  onToggleSelect?: () => void;
}) {
  const fm = record.freeMaleCount ?? 0;
  const ff = record.freeFemaleCount ?? 0;
  const pm = record.paidMaleCount ?? 0;
  const pf = record.paidFemaleCount ?? 0;
  const total = fm + ff + pm + pf;

  return (
    <tr onClick={onClick} className={rowClass(selected)}>
      {onToggleSelect && (
        <SelectCell checked={checked} onToggle={onToggleSelect} label={`${record.date.slice(0, 10)} 실적 선택`} />
      )}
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
export function PartnerRow({
  record,
  onDelete,
  onClick,
  selected,
  checked = false,
  onToggleSelect,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
  onClick?: () => void;
  selected?: boolean;
  checked?: boolean;
  onToggleSelect?: () => void;
}) {
  const isPaidLabel = paidCellLabel(record);
  const isPaidClass =
    record.isPaid === true
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
      : record.isPaid === false
        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300'
        : 'bg-surface-100 text-surface-500 dark:bg-surface-800 dark:text-surface-400';

  return (
    <tr onClick={onClick} className={rowClass(selected)}>
      {onToggleSelect && (
        <SelectCell checked={checked} onToggle={onToggleSelect} label={`${record.date.slice(0, 10)} 실적 선택`} />
      )}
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
export function StaffRow({
  record,
  onDelete,
  onClick,
  selected,
  checked = false,
  onToggleSelect,
}: {
  record: PerformanceRecord;
  onDelete: () => void;
  onClick?: () => void;
  selected?: boolean;
  checked?: boolean;
  onToggleSelect?: () => void;
}) {
  return (
    <tr onClick={onClick} className={rowClass(selected)}>
      {onToggleSelect && (
        <SelectCell checked={checked} onToggle={onToggleSelect} label={`${record.date.slice(0, 10)} 실적 선택`} />
      )}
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
