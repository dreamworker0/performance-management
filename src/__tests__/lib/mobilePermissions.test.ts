import { describe, it, expect } from 'vitest';
import {
  resolveMobilePermissions,
  getDefaultMobilePermissions,
  MOBILE_PAGE_KEYS,
} from '../../types/user';

describe('getDefaultMobilePermissions', () => {
  it('모든 핸드폰 페이지를 show로 반환한다', () => {
    const def = getDefaultMobilePermissions();
    for (const k of MOBILE_PAGE_KEYS) {
      expect(def[k]).toBe('show');
    }
  });
});

describe('resolveMobilePermissions', () => {
  it('템플릿이 없으면 employee도 전부 show', () => {
    const res = resolveMobilePermissions('employee', null);
    expect(res).toEqual(getDefaultMobilePermissions());
  });

  it('employee 템플릿의 hide를 반영하고 미지정 키는 show 유지', () => {
    const res = resolveMobilePermissions('employee', { employee: { stats: 'hide' } });
    expect(res.stats).toBe('hide');
    expect(res.today).toBe('show');
    expect(res['my-records']).toBe('show');
    expect(res.input).toBe('show');
  });

  it('teamLeader 템플릿도 적용된다', () => {
    const res = resolveMobilePermissions('teamLeader', { teamLeader: { today: 'hide' } });
    expect(res.today).toBe('hide');
  });

  it('admin은 템플릿과 무관하게 전부 show', () => {
    const res = resolveMobilePermissions('admin', { employee: { stats: 'hide' } } as never);
    expect(res).toEqual(getDefaultMobilePermissions());
  });

  it('instructor·nutritionist는 공통 탭 비대상이라 전부 show', () => {
    expect(resolveMobilePermissions('instructor', { instructor: { today: 'hide' } } as never)).toEqual(
      getDefaultMobilePermissions(),
    );
    expect(resolveMobilePermissions('nutritionist', null)).toEqual(getDefaultMobilePermissions());
  });
});

// 서버(api/src/routes/usersPermissionRoutes.ts)가 같은 키 목록으로 저장값을 검증한다.
// 한쪽에만 키를 더하면 설정 화면에서 저장이 400으로 막힌다.
describe('휴대폰 메뉴 키 — 화면과 서버가 같다', () => {
  it('이용자 탭(clients)이 있고 서버 목록과 같다', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('api/src/routes/usersPermissionRoutes.ts', 'utf-8');
    const m = /const MOBILE_PAGE_KEYS = \[([^\]]+)\]/.exec(src);
    const serverKeys = m![1].split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
    expect([...MOBILE_PAGE_KEYS]).toContain('clients');
    expect(serverKeys).toEqual([...MOBILE_PAGE_KEYS]);
  });
});
