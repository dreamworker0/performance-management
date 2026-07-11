import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  resolveRolePermissions,
  getSystemDefaultPermissions,
  ADMIN_PAGE_KEYS,
} from '../lib/pagePermissions.js';
import type { AdminPagePermissions, AdminPageKey } from '../lib/pagePermissions.js';
import { requirePagePermission, requireAnyPagePermission } from '../middleware/auth.js';
import type { Role } from '../middleware/auth.js';

/**
 * 프론트 src/types/user.ts resolveRolePermissions와 동일한 결과를 내는지 검증하는
 * 매트릭스 테스트. 프론트 로직이 바뀌면 이 표도 함께 갱신해야 한다.
 */
describe('resolveRolePermissions — UI/API 권한 매트릭스 일치', () => {
  it('superAdmin/admin은 항상 전체 write', () => {
    for (const role of ['superAdmin', 'admin'] as Role[]) {
      const resolved = resolveRolePermissions(role, { clients: 'none' }, null);
      for (const k of ADMIN_PAGE_KEYS) expect(resolved[k]).toBe('write');
    }
  });

  // [role, override, template, page, expected]
  const matrix: [Role, AdminPagePermissions | null, Record<string, AdminPagePermissions> | null, AdminPageKey, string][] = [
    // 시스템 기본값 (override/template 없음)
    ['employee', null, null, 'dashboard', 'write'],
    ['employee', null, null, 'records', 'write'],
    ['employee', null, null, 'clients', 'none'],
    ['employee', null, null, 'employees', 'none'],
    ['instructor', null, null, 'enrollments', 'write'],
    ['instructor', null, null, 'clients', 'none'],
    ['nutritionist', null, null, 'dashboard', 'write'],
    ['nutritionist', null, null, 'records', 'none'],
    ['teamLeader', null, null, 'employees', 'write'],
    ['teamLeader', null, null, 'clients', 'write'],
    // user override 우선
    ['employee', { clients: 'read' }, null, 'clients', 'read'],
    ['employee', { clients: 'write', records: 'none' }, null, 'records', 'none'],
    // override가 빈 객체면 template/기본값으로 폴백
    ['employee', {}, { employee: { clients: 'write' } }, 'clients', 'write'],
    // org template 폴백
    ['employee', null, { employee: { clients: 'read', records: 'write' } }, 'clients', 'read'],
    ['instructor', null, { instructor: { enrollments: 'none' } }, 'enrollments', 'none'],
    // 관리자 전용 페이지(employees)는 비관리자에게 override가 있어도 none 클램프
    ['employee', { employees: 'write' }, null, 'employees', 'none'],
    ['nutritionist', null, { nutritionist: { employees: 'write' } }, 'employees', 'none'],
    // teamLeader는 클램프 제외
    ['teamLeader', { employees: 'read' }, null, 'employees', 'read'],
  ];

  it.each(matrix)('%s (override=%j, template=%j) → %s = %s', (role, override, template, page, expected) => {
    const resolved = resolveRolePermissions(role, override, template);
    expect(resolved[page] ?? 'none').toBe(expected);
  });

  it('getSystemDefaultPermissions는 모든 페이지 키를 채운다', () => {
    const perms = getSystemDefaultPermissions('employee');
    expect(Object.keys(perms).sort()).toEqual([...ADMIN_PAGE_KEYS].sort());
  });
});

describe('requirePagePermission — 서버 집행 게이트', () => {
  function makeApp(role: Role, pagePermissions?: AdminPagePermissions) {
    const app = express();
    app.use((req, _res, next) => {
      Object.assign(req, { role, uid: 'u1', organizationId: 'org1', pagePermissions });
      next();
    });
    app.get('/clients', requirePagePermission('clients'), (_req, res) => { res.json({ ok: true }); });
    app.post('/clients', requirePagePermission('clients'), (_req, res) => { res.json({ ok: true }); });
    app.post('/clients-write', requirePagePermission('clients', 'write'), (_req, res) => { res.json({ ok: true }); });
    app.get('/shared', requireAnyPagePermission(['clients', 'read'], ['records', 'read']), (_req, res) => { res.json({ ok: true }); });
    return app;
  }

  // [설명, role, permissions, method+path, 기대 status]
  const cases: [string, Role, AdminPagePermissions | undefined, 'get' | 'post', string, number][] = [
    ['admin은 권한 맵과 무관하게 통과', 'admin', { clients: 'none' }, 'post', '/clients', 200],
    ['teamLeader는 권한 맵과 무관하게 통과', 'teamLeader', { clients: 'none' }, 'post', '/clients', 200],
    ['write 권한은 GET 통과', 'employee', { clients: 'write' }, 'get', '/clients', 200],
    ['write 권한은 POST 통과', 'employee', { clients: 'write' }, 'post', '/clients', 200],
    ['read 권한은 GET만 통과', 'employee', { clients: 'read' }, 'get', '/clients', 200],
    ['read 권한은 POST 거부', 'employee', { clients: 'read' }, 'post', '/clients', 403],
    ['none 권한은 GET 거부', 'employee', { clients: 'none' }, 'get', '/clients', 403],
    ['키 없는 페이지는 none 취급', 'employee', { records: 'write' }, 'get', '/clients', 403],
    ['pagePermissions 미주입 시 fail-closed', 'employee', undefined, 'get', '/clients', 403],
    ['명시 write 요구는 read로 불충분', 'employee', { clients: 'read' }, 'post', '/clients-write', 403],
    ['requireAny: 둘 중 하나(records)로 통과', 'employee', { records: 'read' }, 'get', '/shared', 200],
    ['requireAny: 둘 다 없으면 거부', 'employee', { partners: 'write' }, 'get', '/shared', 403],
    ['requireAny: admin 우회', 'admin', undefined, 'get', '/shared', 200],
  ];

  it.each(cases)('%s', async (_desc, role, perms, method, path, expected) => {
    const app = makeApp(role, perms);
    const res = await request(app)[method](path);
    expect(res.status).toBe(expected);
  });
});
