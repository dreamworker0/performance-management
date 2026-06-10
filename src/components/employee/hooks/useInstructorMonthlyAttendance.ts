import { useCallback, useEffect, useState, useMemo } from 'react';
import toast from 'react-hot-toast';
import { getCategories } from '../../../lib/api/categories';
import { getAttendanceMatrix } from '../../../lib/api/performance';
import type { CategoryNode } from '../../../types/category';
import type { AttendanceMatrix } from '../../../types/performance';
import { fetchPublicHolidays } from '../../../lib/holidayApi';

export function useInstructorMonthlyAttendance() {
  const now = new Date();
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [matrix, setMatrix] = useState<AttendanceMatrix | null>(null);
  const [catLoading, setCatLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [holidays, setHolidays] = useState<Record<string, string>>({});
  const [selectedStudent, setSelectedStudent] = useState<AttendanceMatrix['rows'][0] | null>(null);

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

  const classDays = useMemo(() => {
    if (!matrix || matrix.rows.length === 0) return [];
    const days: number[] = [];
    const totalDays = matrix.daysInMonth;
    for (let d = 1; d <= totalDays; d++) {
      const hasAttendance = matrix.rows.some((r) => r.cells[d - 1] === 1);
      if (hasAttendance) {
        days.push(d);
      }
    }
    return days;
  }, [matrix]);

  const getDayStatus = useCallback((d: number) => {
    const dateObj = new Date(year, month - 1, d);
    const day = dateObj.getDay();
    const isWeekend = day === 0 || day === 6; 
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

  return {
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
  };
}
