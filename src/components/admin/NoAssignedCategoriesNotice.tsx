import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

// 담당 사업이 0개일 때의 안내 — 실적 입력 흐름의 여러 단계(통합 검색·사업 선택)에서 같이 쓴다.
// 사업 목록은 담당(팀) 기준으로 좁혀 내려오므로, 담당 지정이 없으면 목록이 비어 막힌다.
// 사업관리 쓰기 권한이 있으면 직접 지정할 수 있고, 없으면 관리자에게 요청해야 한다.
export function NoAssignedCategoriesNotice() {
  const navigate = useNavigate();
  const { getPagePermission } = useAuth();
  const canManageCategories = getPagePermission('categories') === 'write';

  return (
    <div className="rounded-lg border border-dashed border-surface-300 dark:border-surface-600 bg-surface-50 dark:bg-surface-800/40 px-4 py-5 text-center space-y-2">
      <p className="text-sm font-semibold text-surface-700 dark:text-surface-200">
        담당으로 지정된 사업이 없습니다
      </p>
      <p className="text-xs text-surface-500 leading-relaxed">
        실적은 <strong>내가 담당인 사업</strong>에만 입력할 수 있습니다.
        {canManageCategories
          ? ' 사업 관리에서 사업을 등록하고 담당 직원을 지정하면 여기에 나타납니다.'
          : ' 기관 관리자(또는 팀장)에게 담당 사업 지정을 요청해 주세요.'}
      </p>
      {canManageCategories && (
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
