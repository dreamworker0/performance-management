import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import toast from 'react-hot-toast';
import { getAttendanceMatrix } from '../../lib/api/performance';
import type { AttendanceMatrix } from '../../types/performance';
import { fetchPublicHolidays } from '../../lib/holidayApi';

export function MatrixPanel({ categoryId, categoryName }: { categoryId: string; categoryName?: string }) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [matrix, setMatrix] = useState<AttendanceMatrix | null>(null);
  const [loading, setLoading] = useState(false);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  // 인쇄 방향 — 누른 버튼의 방향으로 @page를 바꾼 뒤 인쇄 창을 연다.
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('landscape');
  function printAs(o: 'portrait' | 'landscape') {
    // 인쇄 창이 뜨기 전에 바뀐 @page가 문서에 반영돼 있어야 한다.
    flushSync(() => setOrientation(o));
    window.print();
  }

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const m = await getAttendanceMatrix(categoryId, year, month);
      setMatrix(m);
    } catch {
      toast.error('매트릭스를 불러오지 못했습니다.');
    } finally { setLoading(false); }
  }, [categoryId, year, month]);

  useEffect(() => { load(); }, [load]);

  // 해당 연도의 공휴일 데이터 가져오기
  useEffect(() => {
    let isMounted = true;
    fetchPublicHolidays(year)
      .then((data) => {
        if (isMounted) setHolidays(data);
      })
      .catch((err) => console.error('공휴일 데이터를 가져오는데 실패했습니다:', err));
    return () => {
      isMounted = false;
    };
  }, [year]);

  // 특정 날짜의 주말 및 공휴일 여부를 판단하는 헬퍼 함수
  const getDayStatus = useCallback((d: number) => {
    const dateObj = new Date(year, month - 1, d);
    const day = dateObj.getDay();
    const isWeekend = day === 0 || day === 6; // 0: 일요일, 6: 토요일
    const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const holidayName = holidays[dateStr];
    const isHoliday = !!holidayName;
    return {
      isRed: isWeekend || isHoliday,
      isWeekend,
      isHoliday,
      holidayName,
      day
    };
  }, [year, month, holidays]);

  return (
    <div className="space-y-3">
      {/* 인쇄 전용 CSS 스타일 주입 */}
      <style dangerouslySetInnerHTML={{ __html: `
        /* 표를 지면 폭에 맞춰 줄인다 — 오른쪽이 잘려 나오던 것을 막는다.
           방향은 "세로 인쇄"·"가로 인쇄" 중 누른 쪽. 세로는 31일이 들어가도록 더 작게 찍는다. */
        @page { size: A4 ${orientation}; margin: 8mm; }
        @media print {
          /* 인쇄물 머리 — 어느 프로그램의 출석부인지 종이에서 알 수 있어야 한다. */
          .print-title { display: block !important; }
          /* 사이드바, 헤더, 탭 메뉴, 필터 영역 등 인쇄 시 완전히 숨김 */
          aside,
          nav,
          header,
          .no-print,
          .bg-surface-100,
          button,
          select,
          input {
            display: none !important;
          }

          /* 메인 레이아웃 인쇄 최적화 */
          body, html, main, #root, .p-4, .space-y-4 {
            background: white !important;
            color: black !important;
            margin: 0 !important;
            padding: 0 !important;
            width: 100% !important;
            height: auto !important;
            overflow: visible !important;
            box-shadow: none !important;
          }

          /* 테이블 인쇄 최적화 (선명한 검은색 격자선 및 텍스트) */
          .overflow-x-auto {
            overflow: visible !important;
            border: none !important;
          }
          table {
            width: 100% !important;
            table-layout: fixed !important;
            border-collapse: collapse !important;
            color: black !important;
            font-size: ${orientation === 'portrait' ? '6.5px' : '8px'} !important;
          }
          th, td {
            border: 1px solid #111 !important;
            color: black !important;
            background: transparent !important;
            padding: 2px 0 !important;
            text-align: center !important;
            word-break: keep-all !important;
            overflow: hidden !important;
          }
          /* 이름·합계 칸만 폭을 따로 준다(나머지 날짜 칸은 균등 분배). */
          th:first-child, td:first-child { width: ${orientation === 'portrait' ? '48px' : '64px'} !important; }
          th:last-child, td:last-child { width: ${orientation === 'portrait' ? '24px' : '32px'} !important; }
          th.sticky, td.sticky {
            position: static !important; /* 인쇄 시 sticky 무력화 */
            background: transparent !important;
            border-right: 1px solid #111 !important;
          }
          thead {
            display: table-header-group !important;
          }
          tr {
            page-break-inside: avoid !important;
          }

          /* 인쇄 시 주말 및 공휴일(빨간색) 텍스트/배경 보존을 위한 특수 스타일 */
          .print-red {
            color: #dc2626 !important;
            font-weight: bold !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .print-bg-red {
            background-color: #fef2f2 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
        }
      `}} />

      {/* 인쇄에만 나오는 머리글 — 화면에는 이미 선택기가 보이므로 감춘다. */}
      <div className="print-title hidden text-black">
        <h2 className="text-base font-bold">{categoryName || '출석부'}</h2>
        <p className="text-xs">{year}년 {month}월 출석부</p>
      </div>

      <div className="flex items-center justify-between no-print mb-2">
        <div className="flex items-center gap-2">
          <input type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} className="w-24 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100" />
          <span className="text-sm text-surface-700 dark:text-surface-300">년</span>
          <input type="number" min={1} max={12} value={month} onChange={(e) => setMonth(Math.min(12, Math.max(1, Number(e.target.value))))} className="w-20 px-2 py-1.5 border border-surface-300 dark:border-surface-600 rounded bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100" />
          <span className="text-sm text-surface-700 dark:text-surface-300">월</span>
        </div>

        <div className="flex items-center gap-1.5">
          {(['portrait', 'landscape'] as const).map((o) => (
            <button
              key={o}
              onClick={() => printAs(o)}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-2 font-medium rounded bg-surface-100 text-surface-700 hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-300 dark:hover:bg-surface-700 transition-colors border border-surface-300 dark:border-surface-600"
            >
              <svg className="w-3.5 h-3.5 text-surface-500 dark:text-surface-400" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.821V21h10.56v-7.179m-10.56 0A1.97 1.97 0 0 1 5 11.85V8a1.97 1.97 0 0 1 1.97-1.97h10.06c1.087 0 1.97.882 1.97 1.97v3.85c0 1.087-.882 1.97-1.97 1.97m-10.56 0h10.56M16.5 7.5h.008v.008H16.5V7.5Zm-3-3.75h-3A1.5 1.5 0 0 0 9 5.25v1.5h6v-1.5a1.5 1.5 0 0 0-1.5-1.5Z" />
              </svg>
              {o === 'portrait' ? '세로 인쇄' : '가로 인쇄'}
            </button>
          ))}
        </div>
      </div>

      {loading ? <p className="text-sm text-surface-500">불러오는 중...</p> : !matrix ? null : matrix.rows.length === 0 ? (
        <p className="text-sm text-surface-500">명단이 없습니다.</p>
      ) : (
        <div className="overflow-x-auto border border-surface-200 dark:border-surface-700 rounded">
          <table className="text-xs">
            <thead className="bg-surface-50 dark:bg-surface-800/50 sticky top-0">
              <tr>
                <th className="px-2 py-1 text-left sticky left-0 bg-surface-50 dark:bg-surface-800/50 z-10 border-r border-surface-200 dark:border-surface-700">이름</th>
                {Array.from({ length: matrix.daysInMonth }, (_, i) => i + 1).map((d) => {
                  const { isRed, holidayName, day } = getDayStatus(d);
                  let tooltip = holidayName || '';
                  if (!tooltip) {
                    if (day === 0) tooltip = '일요일';
                    else if (day === 6) tooltip = '토요일';
                  }
                  return (
                    <th
                      key={d}
                      title={tooltip}
                      className={`px-1 py-1 text-center min-w-[24px] cursor-help ${isRed ? 'text-red-600 dark:text-red-400 font-semibold print-red' : ''}`}
                    >
                      {d}
                    </th>
                  );
                })}
                <th className="px-2 py-1 text-center font-semibold border-l border-surface-200 dark:border-surface-700">합계</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-100 dark:divide-surface-700">
              {matrix.rows.map((r) => (
                <tr key={r.client.id}>
                  <td className="px-2 py-1 sticky left-0 bg-white dark:bg-surface-900 z-10 border-r border-surface-200 dark:border-surface-700 whitespace-nowrap">{r.client.name}</td>
                  {r.cells.map((c, i) => {
                    const d = i + 1;
                    const { isRed } = getDayStatus(d);
                    return (
                      <td
                        key={i}
                        className={`px-1 py-1 text-center ${isRed ? 'bg-red-50/40 dark:bg-red-950/20 print-bg-red' : ''}`}
                      >
                        {c === 1 ? (
                          <span className={`inline-block w-5 h-5 leading-5 rounded font-semibold ${isRed ? 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 print-red' : 'bg-primary-100 dark:bg-primary-900/40 text-primary-700 dark:text-primary-300'}`}>O</span>
                        ) : (
                          <span className={isRed ? 'text-red-300 dark:text-red-900/40 print-red' : 'text-surface-300 dark:text-surface-700'}>/</span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-2 py-1 text-center font-semibold border-l border-surface-200 dark:border-surface-700">{r.rowTotal}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-surface-50 dark:bg-surface-800/50 font-semibold">
              <tr>
                <td className="px-2 py-1 sticky left-0 bg-surface-50 dark:bg-surface-800/50 z-10 border-r border-surface-200 dark:border-surface-700">합계</td>
                {matrix.colTotals.map((t, i) => {
                  const d = i + 1;
                  const { isRed } = getDayStatus(d);
                  return (
                    <td
                      key={i}
                      className={`px-1 py-1 text-center ${isRed ? 'bg-red-50/40 dark:bg-red-950/20 print-bg-red text-red-600 dark:text-red-400 print-red' : ''}`}
                    >
                      {t || ''}
                    </td>
                  );
                })}
                <td className="px-2 py-1 text-center border-l border-surface-200 dark:border-surface-700">{matrix.grandTotal}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
