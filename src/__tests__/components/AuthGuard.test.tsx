import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

// App 전체(firebase·라우팅 등)를 끌어오지 않도록 상수만 노출한다.
vi.mock('../../App', () => ({ SA_TEST_ROLE_KEY: 'sa-test-role' }));

// useAuth는 테스트마다 갈아끼울 수 있도록 mutable 상태로 모킹.
let authState: Record<string, unknown> = {};
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => authState }));

const mockLogout = vi.fn();
vi.mock('../../lib/auth', () => ({ logout: (...a: unknown[]) => mockLogout(...a) }));

const mockLeaveOrg = vi.fn();
vi.mock('../../lib/api/users', () => ({ leaveOrg: (...a: unknown[]) => mockLeaveOrg(...a) }));

import { AuthGuard, BlockedScreen, type UserRole } from '../../components/auth/AuthGuard';

// 목적지 라우트가 렌더한 텍스트로 리다이렉트 대상을 판별한다.
function renderGuard(
  props: Partial<React.ComponentProps<typeof AuthGuard>> = {},
  initialEntries: string[] = ['/'],
) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <Routes>
        <Route
          path="/"
          element={
            <AuthGuard {...props}>
              <div>CHILD</div>
            </AuthGuard>
          }
        />
        <Route path="/login" element={<div>LOGIN</div>} />
        <Route path="/admin" element={<div>ADMIN</div>} />
        <Route path="/employee" element={<div>EMPLOYEE</div>} />
        <Route path="/super-admin" element={<div>SUPERADMIN</div>} />
        <Route path="/invite" element={<div>INVITE</div>} />
        <Route path="/pending" element={<div>PENDING</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const uid = { uid: 'u1' };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  authState = {};
});

describe('AuthGuard — 인증/역할 라우팅', () => {
  describe('requireAuth', () => {
    it('로그인 안 된 상태로 인증 필요 라우트 접근 시 /login으로 보낸다', () => {
      authState = { user: null, userData: null, isSuperAdmin: false, orgDeleted: false };
      renderGuard({ requireAuth: true });
      expect(screen.getByText('LOGIN')).toBeInTheDocument();
    });

    it('비인증 공개 라우트는 비로그인 상태에서 children을 그대로 렌더한다', () => {
      authState = { user: null, userData: null, isSuperAdmin: false, orgDeleted: false };
      renderGuard({ requireAuth: false });
      expect(screen.getByText('CHILD')).toBeInTheDocument();
    });

    it('로그인 + userData 있으면 인증 라우트에서 children 렌더', () => {
      authState = {
        user: uid,
        userData: { role: 'admin', status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true });
      expect(screen.getByText('CHILD')).toBeInTheDocument();
    });
  });

  describe('requireGuest — 로그인 상태로 게스트 라우트 접근 시 역할별 대시보드로', () => {
    const cases: Array<[UserRole | undefined, string]> = [
      ['superAdmin', 'SUPERADMIN'],
      ['admin', 'ADMIN'],
      ['teamLeader', 'ADMIN'],
      ['employee', 'EMPLOYEE'],
      ['instructor', 'EMPLOYEE'],
      ['nutritionist', 'EMPLOYEE'],
    ];
    it.each(cases)('role=%s → %s', (role, dest) => {
      authState = {
        user: uid,
        userData: { role, status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireGuest: true });
      expect(screen.getByText(dest)).toBeInTheDocument();
    });

    it('역할 없는(무소속) 로그인 사용자는 /invite로', () => {
      authState = {
        user: uid,
        userData: { role: undefined, status: 'active', organizationId: null },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireGuest: true });
      expect(screen.getByText('INVITE')).toBeInTheDocument();
    });

    it('슈퍼관리자 테스트 역할(admin)이 설정되면 그 역할 대시보드로 라우팅', () => {
      localStorage.setItem('sa-test-role', 'admin');
      authState = {
        user: uid,
        userData: { role: 'superAdmin', status: 'active', organizationId: 'org1' },
        isSuperAdmin: true,
        orgDeleted: false,
      };
      renderGuard({ requireGuest: true });
      expect(screen.getByText('ADMIN')).toBeInTheDocument();
    });
  });

  describe('신규가입(userData 없음)', () => {
    it('슈퍼관리자는 userData 없어도 /super-admin', () => {
      authState = { user: uid, userData: null, isSuperAdmin: true, orgDeleted: false };
      renderGuard({ requireAuth: true, requireOrgSetup: true });
      expect(screen.getByText('SUPERADMIN')).toBeInTheDocument();
    });

    it('일반 신규가입자는 requireOrgSetup 라우트에서 /invite로', () => {
      authState = { user: uid, userData: null, isSuperAdmin: false, orgDeleted: false };
      renderGuard({ requireAuth: true, requireOrgSetup: true });
      expect(screen.getByText('INVITE')).toBeInTheDocument();
    });
  });

  describe('차단 상태', () => {
    it('disabled 계정은 비활성화 안내 화면을 보여준다', () => {
      authState = {
        user: uid,
        userData: { role: 'employee', status: 'disabled', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true });
      expect(screen.getByText('계정이 비활성화되었습니다')).toBeInTheDocument();
      expect(screen.queryByText('CHILD')).not.toBeInTheDocument();
    });

    it('resigned 계정은 접속 차단 안내 화면을 보여준다', () => {
      authState = {
        user: uid,
        userData: { role: 'employee', status: 'resigned', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true });
      expect(screen.getByText('계정 접속이 차단되었습니다')).toBeInTheDocument();
    });

    // 서버가 차단 계정의 본인 탈퇴를 403으로 막는다(차단 우회 재가입 방지) — 누를 수 없는 버튼을 보이지 않는다.
    it.each(['disabled', 'resigned'])('%s 계정에는 "다른 기관으로 가입" 버튼이 없다', (status) => {
      authState = {
        user: uid,
        userData: { role: 'employee', status, organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true });
      expect(screen.queryByText('다른 기관으로 가입')).not.toBeInTheDocument();
      expect(screen.getByText('로그아웃')).toBeInTheDocument();
    });

    it('기관이 삭제되면 기관 삭제 안내 화면을 보여준다', () => {
      authState = {
        user: uid,
        userData: { role: 'admin', status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: true,
      };
      renderGuard({ requireAuth: true });
      expect(screen.getByText('기관이 삭제되었습니다')).toBeInTheDocument();
    });
  });

  describe('기관 셋업', () => {
    it('무소속 사용자는 requireOrgSetup에서 /invite로', () => {
      authState = {
        user: uid,
        userData: { role: 'employee', status: 'active', organizationId: null },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, requireOrgSetup: true });
      expect(screen.getByText('INVITE')).toBeInTheDocument();
    });

    it('승인 대기 중인 admin은 /pending으로', () => {
      authState = {
        user: uid,
        userData: { role: 'admin', status: 'active', organizationId: 'org1', organizationStatus: 'pending' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, requireOrgSetup: true });
      expect(screen.getByText('PENDING')).toBeInTheDocument();
    });
  });

  describe('allowedRoles 역할 게이트', () => {
    it('허용 역할이면 children 렌더', () => {
      authState = {
        user: uid,
        userData: { role: 'admin', status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, allowedRoles: ['admin'] });
      expect(screen.getByText('CHILD')).toBeInTheDocument();
    });

    it('권한 페이지가 있는 employee는 admin 라우트를 통과한다(부여된 페이지 존재)', () => {
      authState = {
        user: uid,
        // 시스템 기본값상 employee는 dashboard·records 권한 보유 → 통과
        userData: { role: 'employee', status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, allowedRoles: ['admin'] });
      expect(screen.getByText('CHILD')).toBeInTheDocument();
    });

    it('부여 페이지가 전혀 없는 nutritionist는 admin 라우트에서 /employee로', () => {
      authState = {
        user: uid,
        // nutritionist 기본값은 dashboard만 → override로 전부 none 처리
        userData: {
          role: 'nutritionist',
          status: 'active',
          organizationId: 'org1',
          adminPagePermissions: { dashboard: 'none' },
        },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, allowedRoles: ['admin'] });
      expect(screen.getByText('EMPLOYEE')).toBeInTheDocument();
    });

    it('권한 없는 teamLeader가 employee 전용 라우트 접근 시 /admin으로', () => {
      authState = {
        user: uid,
        userData: { role: 'teamLeader', status: 'active', organizationId: 'org1' },
        isSuperAdmin: false,
        orgDeleted: false,
      };
      renderGuard({ requireAuth: true, allowedRoles: ['employee'] });
      expect(screen.getByText('ADMIN')).toBeInTheDocument();
    });
  });
});

describe('BlockedScreen — 기관 이전 동작', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { href: '' },
    });
  });

  it('"다른 기관으로 가입" 클릭 시 leaveOrg 후 /invite로 이동', async () => {
    mockLeaveOrg.mockResolvedValueOnce(undefined);
    render(<BlockedScreen emoji="🔒" title="차단" description="설명" />);
    fireEvent.click(screen.getByText('다른 기관으로 가입'));
    await waitFor(() => expect(mockLeaveOrg).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(window.location.href).toBe('/invite'));
  });

  it('leaveOrg 실패 시 안전하게 로그아웃', async () => {
    mockLeaveOrg.mockRejectedValueOnce(new Error('네트워크'));
    render(<BlockedScreen emoji="🔒" title="차단" description="설명" />);
    fireEvent.click(screen.getByText('다른 기관으로 가입'));
    await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
  });

  it('로그아웃 버튼 클릭 시 logout 호출', () => {
    render(<BlockedScreen emoji="🔒" title="차단" description="설명" />);
    fireEvent.click(screen.getByText('로그아웃'));
    expect(mockLogout).toHaveBeenCalledTimes(1);
  });
});
