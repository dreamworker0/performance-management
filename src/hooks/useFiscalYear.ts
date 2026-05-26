import { useEffect, useState } from 'react';
import { currentFiscalYear } from '../lib/fiscalYear';
import { getCategoryYears } from '../lib/api/categories';

// 회계연도는 항상 양력 1월 시작 고정.
// 현재 회계연도 + 사용자가 선택한 년도 + 데이터가 있는 년도 목록을 노출.
export function useFiscalYear() {
  const thisYear = currentFiscalYear();
  const [year, setYear] = useState<number>(thisYear);
  const [availableYears, setAvailableYears] = useState<number[]>([thisYear]);

  useEffect(() => {
    let cancelled = false;
    getCategoryYears()
      .then((years) => {
        if (cancelled) return;
        const set = new Set<number>(years);
        set.add(thisYear);
        setAvailableYears(Array.from(set).sort((a, b) => b - a));
      })
      .catch(() => {
        if (cancelled) return;
        setAvailableYears([thisYear]);
      });
    return () => { cancelled = true; };
  }, [thisYear]);

  return { year, setYear, currentYear: thisYear, availableYears };
}
