import { ReactNode, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { SA_TEST_ROLE_KEY } from '../../App';
import { logout } from '../../lib/auth';
import { leaveOrg } from '../../lib/api/users';
import { resolveRolePermissions, ADMIN_PAGE_KEYS } from '../../types/user';

/** 비활성화/기관 삭제 등 차단 상태 공통 화면 */
export function BlockedScreen({ emoji, title, description, allowTransfer = true }: {
  emoji: string;
  title: string;
  description: ReactNode;
  /** false면 "다른 기관으로 가입"을 숨긴다 — 퇴사·비활성 계정은 서버가 본인 탈퇴를 403으로 막는다 */
  allowTransfer?: boolean;
}) {
  // 현재 기관을 떠나(org·팀 비우고 차단 해제) 초대 코드로 다른 기관에 재가입한다.
  // 전체 리로드로 useAuth가 /me를 다시 불러(org=null·active) 초대 페이지로 진입한다(재로그인 불필요).
  const handleTransferOrg = async () => {
    try {
      await leaveOrg();
      window.location.href = '/invite';
    } catch (err) {
      // 탈퇴 실패 시 계정이 어중간해지지 않도록 안전하게 로그아웃한다.
      console.error('기관 탈퇴 실패:', err);
      await logout();
    }
  };
  return (
    <div className="min-h-dvh bg-surface-50 dark:bg-surface-950 flex items-center justify-center p-4">
      <div className="glass-card max-w-md w-full p-8 text-center">
        <div className="text-5xl mb-4">{emoji}</div>
        <h2 className="text-xl font-bold text-surface-900 dark:text-surface-100 mb-2">{title}</h2>
        <p className="text-surface-500 dark:text-surface-400 text-sm mb-6">{description}</p>
        <div className="space-y-3">
          {allowTransfer && (
            <button onClick={handleTransferOrg} className="btn-primary w-full">
              다른 기관으로 가입
            </button>
          )}
          <button
            onClick={() => { logout(); }}
            className="btn-ghost w-full text-surface-500"
          >
            로그아웃
          </button>
        </div>
      </div>
    </div>
  );
}

export type UserRole = 'superAdmin' | 'admin' | 'teamLeader' | 'employee' | 'instructor' | 'nutritionist';

interface AuthGuardProps {
  children: ReactNode;
  requireAuth?: boolean;
  requireGuest?: boolean;
  allowedRoles?: UserRole[];
  requireOrgSetup?: boolean;
}

export function AuthGuard({
  children,
  requireAuth = false,
  requireGuest = false,
  allowedRoles,
  requireOrgSetup = false,
}: AuthGuardProps) {
  const { user, userData, isSuperAdmin, orgDeleted } = useAuth();
  const saTestRole = useMemo(() => (isSuperAdmin ? localStorage.getItem(SA_TEST_ROLE_KEY) : null), [isSuperAdmin]);

  // 1. 비로그인 상태 가드 (Guest 전용 라우트 접근 시 대시보드로 이동)
  if (requireGuest && user) {
    let effectiveRole = userData?.role as UserRole | undefined;
    if (isSuperAdmin && saTestRole) {
      if (saTestRole === 'admin') effectiveRole = 'admin';
      else if (saTestRole === 'employee') effectiveRole = 'employee';
      else if (saTestRole === 'teamLeader') effectiveRole = 'teamLeader';
      else if (saTestRole === 'instructor') effectiveRole = 'instructor';
      else if (saTestRole === 'nutritionist') effectiveRole = 'nutritionist';
    }

    if (effectiveRole === 'superAdmin') return <Navigate to="/super-admin" replace />;
    if (effectiveRole === 'admin' || effectiveRole === 'teamLeader') return <Navigate to="/admin" replace />;
    if (effectiveRole === 'employee' || effectiveRole === 'instructor' || effectiveRole === 'nutritionist') return <Navigate to="/employee" replace />;
    return <Navigate to="/invite" replace />;
  }

  // 2. 로그인 필요 가드
  if (requireAuth && !user) {
    return <Navigate to="/login" replace />;
  }

  if (!requireAuth && !user) {
    return <>{children}</>;
  }

  if (requireAuth && user && !userData) {
    // 유저 데이터 로딩을 아직 못한 것이 아니라 실제로 없는 경우 (신규가입)
    // superAdmin은 기관 소속 없이도 접근 가능하므로 invite로 보내지 않음
    if (isSuperAdmin) {
      return <Navigate to="/super-admin" replace />;
    }
    if (requireOrgSetup) {
      return <Navigate to="/invite" replace />;
    }
  }

  // 3. 차단된 사용자 (disabled / resigned)
  if (userData?.status === 'disabled' || userData?.status === 'resigned') {
    const isResigned = userData?.status === 'resigned';
    return (
      <BlockedScreen
        emoji="🔒"
        allowTransfer={false}
        title={isResigned ? '계정 접속이 차단되었습니다' : '계정이 비활성화되었습니다'}
        description={
          isResigned ? (
            <>퇴사 또는 차단 처리된 계정입니다.<br />문의 사항은 기관 관리자에게 연락해 주세요.</>
          ) : (
            <>기관 관리자에 의해 계정이 비활성화되었습니다.<br />관리자가 다시 활성화하면 이용하실 수 있습니다.</>
          )
        }
      />
    );
  }

  // 4. 기관 삭제됨
  if (orgDeleted) {
    return (
      <BlockedScreen
        emoji="🏢"
        title="기관이 삭제되었습니다"
        description={<>소속 기관이 관리자에 의해 삭제되었습니다.<br />다른 기관의 초대 코드로 새로 가입할 수 있습니다.</>}
      />
    );
  }

  // 5. 기관 셋업 파악 (기관 소속 전)
  if (requireOrgSetup && userData) {
    if (!userData.organizationId && !isSuperAdmin) {
      return <Navigate to="/invite" replace />;
    }
    if (userData.role === 'admin' && userData.organizationStatus === 'pending') {
      return <Navigate to="/pending" replace />;
    }
  }

  // 6. Role 권한 파악
  if (allowedRoles && userData) {
    // 슈퍼관리자 테스트 모드 적용
    let effectiveRole = userData.role as UserRole;
    if (isSuperAdmin) {
      if (saTestRole === 'admin') effectiveRole = 'admin';
      else if (saTestRole === 'employee') effectiveRole = 'employee';
      else if (saTestRole === 'teamLeader') effectiveRole = 'teamLeader';
      else if (saTestRole === 'instructor') effectiveRole = 'instructor';
      else if (saTestRole === 'nutritionist') effectiveRole = 'nutritionist';
      else effectiveRole = 'superAdmin';
    }

    if (!allowedRoles.includes(effectiveRole)) {
      // employee/instructor/nutritionist 등 일반 역할군이 /admin 경로에 접근할 때:
      // 실제 권한 맵 중 하나라도 'read' 또는 'write'가 있으면 통과
      const isAdminRoute = allowedRoles.includes('admin');
      
      const permissions = resolveRolePermissions(
        effectiveRole,
        userData.adminPagePermissions,
        userData.rolePermissionTemplates
      );
      const hasGrantedPages = ADMIN_PAGE_KEYS.some(k => (permissions[k] ?? 'none') !== 'none');
      const isEmployeeRole = ['employee', 'instructor', 'nutritionist'].includes(effectiveRole);

      if (isAdminRoute && isEmployeeRole && hasGrantedPages) {
        // 통과 — AdminLayout 내부에서 최종 권한이 있는 페이지만 노출
      } else {
        // 권한 없음 → 자신의 대시보드로 리다이렉트
        if (effectiveRole === 'superAdmin') return <Navigate to="/super-admin" replace />;
        if (effectiveRole === 'admin' || effectiveRole === 'teamLeader') return <Navigate to="/admin" replace />;
        return <Navigate to="/employee" replace />;
      }
    }
  }

  return <>{children}</>;
}
