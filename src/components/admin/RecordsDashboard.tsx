import { useState } from 'react';
import { format, startOfMonth, endOfMonth } from 'date-fns';

// TODO: 실적 현황 대시보드 구현 예정
// - 월별 실적 집계 (프로그램 참여 / 상담 / 급식 / 방문)
// - 직원별 실적 현황 테이블
// - 기간 필터 (월 선택)
// - Excel/PDF 내보내기

export default function RecordsDashboard() {
  const [month, setMonth] = useState(format(new Date(), 'yyyy-MM'));
  const from = format(startOfMonth(new Date(month + '-01')), 'yyyy-MM-dd');
  const to = format(endOfMonth(new Date(month + '-01')), 'yyyy-MM-dd');

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-surface-900 dark:text-surface-100">
          실적 현황
        </h1>
        <input
          type="month"
          value={month}
          onChange={e => setMonth(e.target.value)}
          className="border rounded px-2 py-1 text-sm text-surface-900 dark:text-surface-100 bg-white dark:bg-surface-800 border-surface-300 dark:border-surface-600 focus:outline-none focus:ring-1 focus:ring-primary-500 dark:[color-scheme:dark]"
        />
      </div>

      {/* 집계 카드 4종 */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: '프로그램 참여', color: 'bg-blue-50 dark:bg-blue-950', value: '-' },
          { label: '상담', color: 'bg-green-50 dark:bg-green-950', value: '-' },
          { label: '급식·식사', color: 'bg-orange-50 dark:bg-orange-950', value: '-' },
          { label: '방문·재가', color: 'bg-purple-50 dark:bg-purple-950', value: '-' },
        ].map(card => (
          <div key={card.label} className={`${card.color} rounded-lg p-4`}>
            <p className="text-xs text-surface-500 dark:text-surface-400">{card.label}</p>
            <p className="mt-1 text-2xl font-bold text-surface-900 dark:text-surface-100">
              {card.value}
            </p>
            <p className="text-xs text-surface-400">건</p>
          </div>
        ))}
      </div>

      {/* 상세 테이블 영역 (TODO) */}
      <div className="rounded-lg border border-surface-200 dark:border-surface-700 p-8 text-center text-surface-400">
        <p className="text-sm">
          {from} ~ {to} 기간의 실적 상세 테이블이 여기에 표시됩니다.
        </p>
        <p className="mt-1 text-xs">구현 예정 — API: GET /api/programs/records?from=&to=</p>
      </div>
    </div>
  );
}
