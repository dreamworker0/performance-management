// orgGuard 미들웨어 — 기관 소속 필수 & 교차 기관 접근 차단(멀티테넌트 격리 핵심)
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Request, Response, NextFunction } from 'express';
import { orgGuard } from '../middleware/orgGuard.js';
import type { Role } from '../middleware/auth.js';

function run(opts: {
  role: Role;
  organizationId: string | null;
  uid?: string;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
}) {
  const req = {
    role: opts.role,
    organizationId: opts.organizationId,
    uid: opts.uid ?? 'u1',
    body: opts.body ?? {},
    query: opts.query ?? {},
    method: 'POST',
    originalUrl: '/api/x',
  } as unknown as Request;

  let statusCode: number | undefined;
  let jsonBody: unknown;
  const res = {
    status(code: number) { statusCode = code; return this; },
    json(payload: unknown) { jsonBody = payload; return this; },
  } as unknown as Response;

  const next = vi.fn() as unknown as NextFunction;
  orgGuard(req, res, next);
  return { statusCode, jsonBody, nextCalled: (next as unknown as ReturnType<typeof vi.fn>).mock.calls.length > 0 };
}

beforeEach(() => vi.clearAllMocks());

describe('orgGuard', () => {
  it('superAdmin은 organizationId 없이도, 타 기관 지정에도 통과(bypass)', () => {
    const a = run({ role: 'superAdmin', organizationId: null });
    expect(a.nextCalled).toBe(true);
    const b = run({ role: 'superAdmin', organizationId: 'orgHQ', body: { organizationId: 'orgX' } });
    expect(b.nextCalled).toBe(true);
  });

  it('기관 미소속(organizationId 없음) 일반 사용자는 403', () => {
    const r = run({ role: 'employee', organizationId: null });
    expect(r.statusCode).toBe(403);
    expect(r.nextCalled).toBe(false);
  });

  it('본인 기관과 일치하는 body.organizationId는 통과', () => {
    const r = run({ role: 'admin', organizationId: 'orgA', body: { organizationId: 'orgA' } });
    expect(r.nextCalled).toBe(true);
    expect(r.statusCode).toBeUndefined();
  });

  it('body.organizationId가 타 기관이면 403 (교차 기관 쓰기 차단)', () => {
    const r = run({ role: 'admin', organizationId: 'orgA', body: { organizationId: 'orgB' } });
    expect(r.statusCode).toBe(403);
    expect(r.nextCalled).toBe(false);
  });

  it('query.organizationId가 타 기관이면 403 (교차 기관 조회 차단)', () => {
    const r = run({ role: 'employee', organizationId: 'orgA', query: { organizationId: 'orgB' } });
    expect(r.statusCode).toBe(403);
    expect(r.nextCalled).toBe(false);
  });

  it('organizationId를 지정하지 않은 요청은 통과(자신의 기관으로 처리)', () => {
    const r = run({ role: 'instructor', organizationId: 'orgA' });
    expect(r.nextCalled).toBe(true);
  });
});
