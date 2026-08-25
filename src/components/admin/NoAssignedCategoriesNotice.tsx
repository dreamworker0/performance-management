import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useFiscalYear } from '../../hooks/useFiscalYear';
import { getCategoryYears } from '../../lib/api/categories';

// 입력할 수 있는 사업이 0개일 때의 안내 — 실적 입력(통합 검색·사업 선택)과 출석부 관리에서 같이 쓴다.
//
// 원인이 셋인데 예전에는 전부 "담당 미지정"으로 단정해 오진을 유도했다. 실제로 제일 흔한 원인은
// 회계연도 불일치였다(사업은 2027년에 등록했는데 활성 회계연도는 2026년). 그래서 원인을 갈라 안내한다.
//   1. 기관에 사업이 아예 없다        → 사업 등록
//   2. 이 연도에만 없다(다른 연도에 있다) → 활성 회계연도 확인 또는 이 연도 사업 등록
//   3. 이 연도에 사업은 있다          → 담당 배정 또는 비활성 상태
//                                       (관리자는 배정과 무관하게 전체를 보므로 담당 문제가 아니다)
//
// 판정은 /categories/years(기관 전체, 역할 스코프 없음)로 한다. 강사도 정확한 연도 정보를 받는다.
export function NoAssignedCategoriesNotice() {
  const navigate = useNavigate();
  const { getPagePermission, userData } = useAuth();
  const canManageCategories = getPagePermission('categories') === 'write';
  // 관리자는 배정과 무관하게 전체 사업을 받는다(api/src/services/categoryService.ts) —
  // 그래도 0개면 담당 문제가 아니라 활성 여부 문제다. 역할에 따라 원인을 다르게 짚는다.
  const isOrgAdmin = userData?.role === 'admin' || userData?.role === 'superAdmin';
  const { year } = useFiscalYear();

  // null = 아직 확인 중
  const [yearsWithData, setYearsWithData] = useState<number[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getCategoryYears()
      .then((rows) => {
        if (!cancelled) setYearsWithData(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        // 연도를 못 받으면 원인을 좁힐 수 없다 — 없는 근거로 단정하지 말고 확인할 것만 나열한다
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const otherYears = (yearsWithData ?? []).filter((y) => y !== year).sort((a, b) => b - a);

  let title: string;
  let body: string;
  if (loadFailed) {
    title = '입력할 수 있는 사업이 없습니다';
    body = '원인을 확인하지 못했습니다. 사업 등록 여부, 기관 설정의 활성 회계연도, 담당 지정을 확인해 주세요.';
  } else if (yearsWithData === null) {
    title = '입력할 수 있는 사업이 없습니다';
    body = '원인을 확인하고 있습니다...';
  } else if (yearsWithData.length === 0) {
    title = '아직 등록된 사업이 없습니다';
    body = canManageCategories
      ? '사업 관리에서 사업을 먼저 등록해야 실적을 입력할 수 있습니다.'
      : '기관 관리자에게 사업 등록을 요청해 주세요.';
  } else if (!yearsWithData.includes(year)) {
    title = `${year}년도에 등록된 사업이 없습니다`;
    body = canManageCategories
      ? `사업이 등록된 연도는 ${otherYears.map((y) => `${y}년`).join(', ')}입니다. 기관 설정에서 활성 회계연도를 바꾸거나, 사업 관리에서 ${year}년도 사업을 등록해 주세요.`
      : `사업이 등록된 연도는 ${otherYears.map((y) => `${y}년`).join(', ')}입니다. 기관 관리자에게 활성 회계연도 확인을 요청해 주세요.`;
  } else if (isOrgAdmin) {
    title = '입력할 수 있는 사업이 없습니다';
    body = `${year}년도 사업은 등록돼 있지만, 활성 상태인 사업 단위(최하위 항목)가 없습니다. 사업 관리에서 활성 여부를 확인해 주세요.`;
  } else {
    title = '담당으로 지정된 사업이 없습니다';
    body = canManageCategories
      ? `${year}년도 사업은 등록돼 있습니다. 사업 관리에서 담당 직원(또는 담당 팀) 지정과 활성 여부를 확인해 주세요.`
      : `${year}년도 사업은 등록돼 있습니다. 기관 관리자(또는 팀장)에게 담당 사업 지정을 요청해 주세요.`;
  }

  return (
    <div className="rounded-lg border border-dashed border-surface-300 dark:border-surface-600 bg-surface-50 dark:bg-surface-800/40 px-4 py-5 text-center space-y-2">
      <p className="text-sm font-semibold text-surface-700 dark:text-surface-200">{title}</p>
      <p className="text-xs text-surface-500 leading-relaxed">{body}</p>
      {canManageCategories && (yearsWithData !== null || loadFailed) && (
        <button
          onClick={() => navigate('/admin/categories')}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white text-xs font-semibold active:scale-95 transition-all"
        >
          <span>사업 관리로 이동</span>
          <span>→</span>
        </button>
      )}
    </div>
  );
}
