import { useCallback, useEffect, useState, useMemo } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../lib/api/categories';
import { getAttendanceMatrix } from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';
import type { AttendanceMatrix } from '../../types/performance';
import { fetchPublicHolidays } from '../../lib/holidayApi';

export default function InstructorMonthlyAttendancePage() {
  const now = new Date();
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [matrix, setMatrix] = useState<AttendanceMatrix | null>(null);
  const [catLoading, setCatLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [holidays, setHolidays] = useState<Record<string, string>>({});

  // 상세 조회를 선택한 학생 행 데이터
  const [selectedStudent, setSelectedStudent] = useState<AttendanceMatrix['rows'][0] | null>(null);

  // 담당 수업 목록 로드
  useEffect(() => {
    setCatLoading(true);
    getCategories(undefined, true)
      .then((rows) => {
        const leafs = rows.filter((c) => c.isLeaf && c.isActive);
        leafs.sort((a, b) => a.path.localeCompare(b.path, 'ko'));
        setCategories(leafs);
        if (leafs.length > 0) setCategoryId(leafs[0].id);
      })
      .catch(() => toast.error('담당 수업을 불러오지 못했습니다.'))
      .finally(() => setCatLoading(false));
  }, []);

  // 매트릭스 데이터 로드
  const loadMatrix = useCallback(async () => {
    if (!categoryId) return;
    setLoading(true);
    try {
      const m = await getAttendanceMatrix(categoryId, year, month);
      setMatrix(m);
    } catch {
      toast.error('월별 출석 정보를 불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }, [categoryId, year, month]);

  useEffect(() => {
    loadMatrix();
  }, [loadMatrix]);

  // 공휴일 로드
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

  // 실제 출석 체크(수업)가 1회 이상 발생한 날짜들의 집합 구하기
  const classDays = useMemo(() => {
    if (!matrix || matrix.rows.length === 0) return [];
    const days: number[] = [];
    const totalDays = matrix.daysInMonth;
    for (let d = 1; d <= totalDays; d++) {
      // 어떤 한 명의 학생이라도 해당 일자에 출석(1) 기록이 있는지 확인
      const hasAttendance = matrix.rows.some((r) => r.cells[d - 1] === 1);
      if (hasAttendance) {
        days.push(d);
      }
    }
    return days;
  }, [matrix]);

  // 주말 및 공휴일 판별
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

  const handlePrevMonth = () => {
    if (month === 1) {
      setYear((prev) => prev - 1);
      setMonth(12);
    } else {
      setMonth((prev) => prev - 1);
    }
    setSelectedStudent(null);
  };

  const handleNextMonth = () => {
    if (month === 12) {
      setYear((prev) => prev + 1);
      setMonth(1);
    } else {
      setMonth((prev) => prev + 1);
    }
    setSelectedStudent(null);
  };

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
            className="w-full px-3 py-2.5 border border-surface-300 dark:border-surface-600 rounded-xl bg-white dark:bg-surface-800 text-sm text-surface-900 dark:text-surface-100 font-medium min-h-[48px]"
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

              // 출석률 계산 (실제 진행 수업일 기준)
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
                      {/* 이니셜 아바타 */}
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
                      {/* 출석 일수 및 출석률 요약 */}
                      <div className="text-right">
                        <p className="text-sm font-bold text-surface-900 dark:text-surface-100">
                          {r.rowTotal} <span className="text-xs font-normal text-surface-400">/ {totalClasses}일</span>
                        </p>
                        <p className="text-[10px] text-surface-400 mt-0.5">출석일수</p>
                      </div>

                      {/* 출석률 배지 */}
                      <div className={`px-2.5 py-1.5 rounded-xl text-xs font-bold ${
                        attendanceRate >= 80
                          ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400'
                          : attendanceRate >= 50
                            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400'
                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
                      }`}>
                        {attendanceRate}%
                      </div>

                      {/* 화살표 아이콘 */}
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

      {/* 미니 달력 팝업 모달 */}
      {selectedStudent && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div 
            className="bg-white dark:bg-surface-900 rounded-3xl w-full max-w-sm overflow-hidden flex flex-col max-h-[90vh] shadow-2xl animate-in fade-in zoom-in-95 duration-150 border border-surface-100 dark:border-surface-800"
            role="dialog"
            aria-modal="true"
          >
            {/* 모달 헤더 */}
            <div className="px-5 py-4 border-b border-surface-100 dark:border-surface-800 bg-surface-50/50 dark:bg-surface-800/20 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-primary-600 dark:text-primary-400">월간 출석 현황</p>
                <h3 className="text-base font-bold text-surface-900 dark:text-surface-100 mt-0.5">
                  {selectedStudent.client.name} <span className="text-xs font-normal text-surface-500">학생</span>
                </h3>
              </div>
              <button
                onClick={() => setSelectedStudent(null)}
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
                            // 출석 표시
                            <span className="w-5 h-5 rounded-full bg-primary-500 text-white flex items-center justify-center text-[10px] font-bold shadow-sm">
                              O
                            </span>
                          ) : isClassDay ? (
                            // 결석 표시 (실제 수업이 진행되었으나 미출석한 날)
                            <span className="w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center text-[10px] font-bold shadow-sm">
                              /
                            </span>
                          ) : (
                            // 수업이 없는 날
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
                onClick={() => setSelectedStudent(null)}
                className="w-full py-3 bg-surface-100 hover:bg-surface-200 dark:bg-surface-800 dark:hover:bg-surface-700 text-surface-700 dark:text-surface-300 rounded-2xl font-bold text-sm transition-colors min-h-[48px]"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
