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
