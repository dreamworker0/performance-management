import { describe, it, expect } from 'vitest';
import { resolveRolePermissions } from '../../types/user';

// API의 GET /users 는 superAdmin/admin/teamLeader 에게만 직원 목록을 허용한다.
// 따라서 employee/instructor/nutritionist 는 페이지 권한 템플릿·override 로
// 'employees' 가 부여돼 있어도 접근할 수 없어야 한다(프론트-API 권한 일치).
describe('resolveRolePermissions — 직원관리(employees) 페이지 잠금', () => {
  it('instructor 템플릿에 employees가 부여돼도 none으로 강제된다', () => {
    const res = resolveRolePermissions('instructor', null, {
      instructor: { dashboard: 'write', employees: 'write', records: 'write' },
    });
    expect(res.employees).toBe('none');
    // 다른 페이지는 템플릿대로 유지
    expect(res.records).toBe('write');
  });

  it('user override로 employees가 부여돼도 none으로 강제된다', () => {
    const res = resolveRolePermissions('employee', { employees: 'read', dashboard: 'write' }, null);
    expect(res.employees).toBe('none');
    expect(res.dashboard).toBe('write');
  });

  it('nutritionist도 employees 접근 불가', () => {
    const res = resolveRolePermissions('nutritionist', null, {
      nutritionist: { employees: 'write' },
    });
    expect(res.employees).toBe('none');
  });

  it('teamLeader는 employees 접근 가능(API 허용 역할)', () => {
    const res = resolveRolePermissions('teamLeader', null, null);
    expect(res.employees).toBe('write'); // 시스템 기본값에 employees 포함
  });

  it('admin은 모든 페이지 write (제한 없음)', () => {
    const res = resolveRolePermissions('admin', null, null);
    expect(res.employees).toBe('write');
  });
});
