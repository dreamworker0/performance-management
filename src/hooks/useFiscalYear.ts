import { useEffect, useState } from 'react';
import { currentFiscalYear } from '../lib/fiscalYear';
import { getCategoryYears } from '../lib/api/categories';
import { getMyOrganization } from '../lib/api/organizations';

// 회계연도는 항상 양력 1월 시작 고정.
// 우선순위: 관리자가 선언한 activeFiscalYear > 현재 시스템 연도
// 사용자가 선택한 년도 + 데이터가 있는 년도 목록을 노출.
export function useFiscalYear() {
  const thisYear = currentFiscalYear();
  const [year, setYear] = useState<number>(thisYear);
  const [availableYears, setAvailableYears] = useState<number[]>([thisYear]);

  useEffect(() => {
    let cancelled = false;

    // 기관의 activeFiscalYear와 데이터가 있는 연도 목록을 병렬로 조회
    Promise.all([
      getCategoryYears(),
      getMyOrganization().catch(() => null),
    ]).then(([years, org]) => {
      if (cancelled) return;

      // 관리자 선언 연도가 있으면 그것을 기본값으로, 없으면 현재 연도
      const activeYear = org?.activeFiscalYear ?? thisYear;

      const set = new Set<number>(years);
      set.add(thisYear);
      set.add(thisYear + 1); // 항상 다음 연도(내년)도 선택 가능하도록 포함
      set.add(activeYear);   // 선언된 활성 연도는 반드시 목록에 포함

      setAvailableYears(Array.from(set).sort((a, b) => b - a));
      setYear(activeYear); // 기본 선택 연도를 활성 연도로 설정
    }).catch(() => {
      if (cancelled) return;
      setAvailableYears([thisYear, thisYear + 1]);
    });

    return () => { cancelled = true; };
  }, [thisYear]);

  return { year, setYear, currentYear: thisYear, availableYears };
}
