/**
 * postLoginRedirect — 로그인 뒤 돌아갈 경로를 기억했다가 한 번만 돌려준다.
 *
 * 비로그인 방문자가 /apply(기관 사용 신청)를 열면 로그인부터 받아야 한다(신청 API가 토큰을 요구).
 * 로그인을 마치면 /invite가 아니라 원래 보던 신청서로 돌아와야 한다.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { rememberPostLoginPath, consumePostLoginPath, forgetPostLoginPath } from '../../lib/postLoginRedirect';

describe('postLoginRedirect', () => {
    beforeEach(() => {
        sessionStorage.clear();
        vi.restoreAllMocks();
    });

    it('로그인 화면에서 소비하면 기억한 경로를 돌려주고 지운다', () => {
        rememberPostLoginPath('/apply');
        expect(consumePostLoginPath('/login')).toBe('/apply');
        // 한 번만 쓴다 — 다음 로그인에 또 끌려가지 않는다
        expect(consumePostLoginPath('/login')).toBeNull();
    });

    it('로그인 화면이 아닌 곳에서 로그인 상태가 되면 돌려보내지 않고 지우기만 한다', () => {
        rememberPostLoginPath('/apply');
        expect(consumePostLoginPath('/admin')).toBeNull();
        expect(consumePostLoginPath('/login')).toBeNull();
    });

    it('버리면 다음 로그인에 돌려보내지 않는다', () => {
        rememberPostLoginPath('/apply');
        forgetPostLoginPath();
        expect(consumePostLoginPath('/login')).toBeNull();
    });

    it('허용 목록에 없는 값은 따르지 않는다 (오픈 리다이렉트 방지)', () => {
        sessionStorage.setItem('postLoginRedirect', '//evil.example.com');
        expect(consumePostLoginPath('/login')).toBeNull();
    });

    it('저장소 접근이 막혀도 던지지 않는다', () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
        vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => { throw new Error('blocked'); });
        expect(() => rememberPostLoginPath('/apply')).not.toThrow();
        expect(() => forgetPostLoginPath()).not.toThrow();
        expect(consumePostLoginPath('/login')).toBeNull();
    });
});
