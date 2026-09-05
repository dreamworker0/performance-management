import type { AttendanceMatrix } from '../../types/performance';
import { useDialog } from '../../hooks/useDialog';

interface Props {
  selectedStudent: AttendanceMatrix['rows'][0];
  onClose: () => void;
  year: number;
  month: number;
  matrix: AttendanceMatrix;
  classDays: number[];
  getDayStatus: (d: number) => { isRed: boolean; isWeekend: boolean; isHoliday: boolean; holidayName: string | undefined; day: number };
}

export default function AttendanceDetailModal({ selectedStudent, onClose, year, month, matrix, classDays, getDayStatus }: Props) {
  // role·aria-modal 은 이미 있었지만 Escape·포커스 트랩·포커스 복원이 없었다.
  // 마운트되면 곧 열린 상태다 — 호출부가 조건부로 렌더한다.
  const { dialogProps, titleId, requestClose } = useDialog({ open: true, onClose });

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" role="presentation" onClick={requestClose}>
      <div
        {...dialogProps}
        className="bg-white dark:bg-surface-900 rounded-3xl w-full max-w-sm overflow-hidden flex flex-col max-h-[90vh] shadow-2xl animate-in fade-in zoom-in-95 duration-150 border border-surface-100 dark:border-surface-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 모달 헤더 */}
        <div className="px-5 py-4 border-b border-surface-100 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-800/20 flex items-center justify-between">
          <div>
            <p className="text-xs font-semibold text-primary-600 dark:text-primary-400">월간 출석 현황</p>
            <h3 id={titleId} className="text-base font-bold text-surface-900 dark:text-surface-100 mt-0.5">
              {selectedStudent.client.name} <span className="text-xs font-normal text-surface-500">학생</span>
            </h3>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-surface-400 hover:bg-surface-100 dark:hover:bg-surface-850 hover:text-surface-700 dark:hover:text-surface-200 transition-colors"
            aria-label="닫기"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* 모달 본문 - 7열 달력 그리드 */}
        <div className="p-5 overflow-y-auto">
          <div className="grid grid-cols-7 gap-y-3.5 gap-x-2 text-center">
            {/* 요일 헤더 */}
            {['일', '월', '화', '수', '목', '금', '토'].map((day, idx) => (
              <span
                key={day}
                className={`text-xs font-bold pb-2 ${
                  idx === 0 ? 'text-red-500' : idx === 6 ? 'text-blue-500' : 'text-surface-400 dark:text-surface-500'
                }`}
              >
                {day}
              </span>
            ))}

            {/* 달력 날짜 칸 채우기 */}
            {(() => {
              const firstDay = new Date(year, month - 1, 1).getDay();
              const totalDays = matrix?.daysInMonth || 30;
              const cells = [];

              // 1일 시작 전 이전 달 빈칸 처리
              for (let i = 0; i < firstDay; i++) {
                cells.push(<div key={`empty-${i}`} />);
              }

              // 1일부터 말일까지 렌더링
              for (let d = 1; d <= totalDays; d++) {
                const { isRed, holidayName } = getDayStatus(d);
                const isAttended = selectedStudent.cells[d - 1] === 1;
                const isClassDay = classDays.includes(d);

                cells.push(
                  <div 
                    key={d} 
                    className="flex flex-col items-center justify-center min-h-[46px] relative"
                    title={holidayName}
                  >
                    {/* 날짜 숫자 */}
                    <span className={`text-xs font-semibold ${
                      isRed 
                        ? 'text-red-500 dark:text-red-400' 
                        : isClassDay 
                          ? 'text-surface-900 dark:text-surface-100' 
                          : 'text-surface-300 dark:text-surface-600'
                    }`}>
                      {d}
                    </span>

                    {/* 출석/결석/수업없음 기호 */}
                    <div className="h-5 flex items-center justify-center mt-1">
                      {isAttended ? (
                        <span className="w-5 h-5 rounded-full bg-primary-500 text-white flex items-center justify-center text-[10px] font-bold shadow-sm">
                          O
                        </span>
                      ) : isClassDay ? (
                        <span className="w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center text-[10px] font-bold shadow-sm">
                          /
                        </span>
                      ) : (
                        <span className="w-1.5 h-1.5 rounded-full bg-surface-100 dark:bg-surface-800" />
                      )}
                    </div>

                    {/* 연한 공휴일 표시 */}
                    {holidayName && (
                      <span className="absolute -bottom-1 text-[8px] text-red-400 dark:text-red-500/80 scale-90 truncate max-w-[40px]">
                        {holidayName}
                      </span>
                    )}
                  </div>
                );
              }
              return cells;
            })()}
          </div>

          {/* 하단 범례 안내 */}
          <div className="mt-6 pt-4 border-t border-surface-100 dark:border-surface-800 flex items-center justify-center gap-4 text-[10px] text-surface-500">
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-primary-500 text-white flex items-center justify-center text-[9px] font-bold">O</span>
              <span>출석</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center text-[9px] font-bold">/</span>
              <span>결석</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-surface-200 dark:bg-surface-700" />
              <span>수업 없음</span>
            </div>
          </div>
        </div>

        {/* 모달 닫기 버튼 */}
        <div className="p-4 border-t border-surface-100 dark:border-surface-800 bg-surface-50/30 dark:bg-surface-800/10">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-2xl font-bold text-sm transition-colors min-h-[48px]"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
