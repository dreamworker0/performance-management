import AttendanceDetailModal from './AttendanceDetailModal';
import { useInstructorMonthlyAttendance } from './hooks/useInstructorMonthlyAttendance';

export default function InstructorMonthlyAttendancePage() {
  const {
    categories,
    categoryId,
    setCategoryId,
    year,
    month,
    matrix,
    catLoading,
    loading,
    selectedStudent,
    setSelectedStudent,
    classDays,
    getDayStatus,
    handlePrevMonth,
    handleNextMonth
  } = useInstructorMonthlyAttendance();

  if (catLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 spinner" />
      </div>
    );
  }

  if (categories.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
        <div className="w-16 h-16 rounded-full bg-surface-100 dark:bg-surface-800 flex items-center justify-center">
          <svg className="w-8 h-8 text-surface-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
          </svg>
        </div>
        <p className="text-sm font-medium text-surface-700 dark:text-surface-300">담당 수업이 없습니다</p>
        <p className="text-xs text-surface-500">관리자에게 수업 배정을 요청해주세요.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 수업 선택 */}
      <div className="space-y-1">
        <p className="text-xs font-medium text-surface-500 dark:text-surface-400">수업 선택</p>
        {categories.length === 1 ? (
          <div className="px-3 py-2.5 rounded-xl bg-primary-50 dark:bg-primary-900/20 border border-primary-200 dark:border-primary-800">
            <p className="text-sm font-semibold text-primary-700 dark:text-primary-300">{categories[0].name}</p>
            <p className="text-xs text-primary-500 mt-0.5">{categories[0].path}</p>
          </div>
        ) : (
          <select
            value={categoryId}
            onChange={(e) => { setCategoryId(e.target.value); setSelectedStudent(null); }}
            className="w-full px-3 py-2.5 border border-surface-300 dark:border-surface-600 rounded-xl bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 font-medium min-h-[48px] dark:[color-scheme:dark]"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* 월 선택 네비게이터 */}
      <div className="flex items-center justify-between bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl px-3 py-2">
        <button
          onClick={handlePrevMonth}
          className="flex items-center justify-center w-11 h-11 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors min-h-[44px]"
          aria-label="이전 달"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </button>

        <div className="flex flex-col items-center">
          <p className="text-base font-bold text-surface-900 dark:text-surface-100">
            {year}년 {month}월
          </p>
        </div>

        <button
          onClick={handleNextMonth}
          className="flex items-center justify-center w-11 h-11 rounded-lg text-surface-500 hover:text-surface-900 dark:hover:text-surface-100 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors min-h-[44px]"
          aria-label="다음 달"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        </button>
      </div>

      {/* 수업 일수 요약 배너 */}
      {!loading && matrix && matrix.rows.length > 0 && (
        <div className="bg-primary-50 dark:bg-primary-950/20 border border-primary-100 dark:border-primary-900/60 rounded-xl px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-primary-600 dark:text-primary-400" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" />
            </svg>
            <span className="text-xs font-semibold text-primary-800 dark:text-primary-300">
              이번 달 진행된 총 수업 일수
            </span>
          </div>
          <span className="text-sm font-bold text-primary-600 dark:text-primary-400">
            {classDays.length}일
          </span>
        </div>
      )}

      {/* 요약 카드 목록 */}
      <div className="space-y-3">
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-6 h-6 spinner" />
          </div>
        ) : !matrix || matrix.rows.length === 0 ? (
          <div className="text-center py-16 bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl">
            <p className="text-sm text-surface-500">등록된 출석 명단이나 데이터가 없습니다.</p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {matrix.rows.map((r) => {
              const initial = r.client.name?.slice(0, 1) ?? '?';
              const clientNumberText = `이용자 번호: ${r.client.clientNumber}`;

              const totalClasses = classDays.length;
              const attendanceRate = totalClasses > 0 
                ? Math.round((r.rowTotal / totalClasses) * 100) 
                : 0;

              return (
                <li key={r.client.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedStudent(r)}
                    className="w-full flex items-center justify-between p-4 bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-2xl text-left active:scale-[0.98] transition-transform duration-100 hover:bg-surface-50/50 dark:hover:bg-surface-800/30 shadow-sm min-h-[72px]"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-11 h-11 rounded-full bg-primary-100 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400 flex items-center justify-center font-bold text-sm">
                        {initial}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                          {r.client.name}
                        </p>
                        <p className="text-xs text-surface-500 mt-0.5">
                          {clientNumberText}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                          {r.rowTotal} <span className="text-xs font-normal text-surface-400">/ {totalClasses}일</span>
                        </p>
                        <p className="text-[10px] text-surface-400 mt-0.5">출석일수</p>
                      </div>

                      <div className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${
                        attendanceRate >= 80
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400'
                          : attendanceRate >= 50
                            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
                      }`}>
                        {attendanceRate}%
                      </div>

                      <svg className="w-4 h-4 text-surface-300 dark:text-surface-600" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                      </svg>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {selectedStudent && matrix && (
        <AttendanceDetailModal
          selectedStudent={selectedStudent}
          onClose={() => setSelectedStudent(null)}
          year={year}
          month={month}
          matrix={matrix}
          classDays={classDays}
          getDayStatus={getDayStatus}
        />
      )}
    </div>
  );
}
