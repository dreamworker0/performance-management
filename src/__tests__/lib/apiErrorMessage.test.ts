/**
 * 서버가 준 실패 사유를 화면까지 가져오는 헬퍼.
 *
 * apiFetch는 ApiError(status, message, body)를 던지는데 src/components/** 에서
 * ApiError를 import하는 곳이 0건이었다. 훅들이 catch에서 body.error를 버리고
 * 자기 문구로 덮어써, 사용자는 왜 실패했는지 알 수 없었다(2026-09-03 전수 감사).
 */
import { describe, it, expect } from 'vitest';
import { ApiError } from '../../lib/api/client';
import { getApiErrorMessage } from '../../lib/api/errorMessage';

describe('getApiErrorMessage', () => {
    it('ApiError면 서버가 준 body.error를 우선한다', () => {
        const err = new ApiError(403, '요청에 실패했습니다.', { error: '페이지 접근 권한이 없습니다.' });
        expect(getApiErrorMessage(err)).toBe('페이지 접근 권한이 없습니다.');
    });

    it('body.error가 없으면 ApiError의 message를 쓴다', () => {
        expect(getApiErrorMessage(new ApiError(500, '서버 오류'))).toBe('서버 오류');
    });

    it('body.error가 문자열이 아니면 무시한다', () => {
        const err = new ApiError(400, '요청에 실패했습니다.', { error: { code: 'x' } });
        expect(getApiErrorMessage(err)).toBe('요청에 실패했습니다.');
    });

    it('일반 Error면 message를 쓴다', () => {
        expect(getApiErrorMessage(new Error('네트워크 연결 실패'))).toBe('네트워크 연결 실패');
    });

    it('message가 빈 Error나 알 수 없는 값은 기본 문구', () => {
        expect(getApiErrorMessage(new Error(''))).toBe('데이터를 불러오지 못했습니다.');
        expect(getApiErrorMessage(null)).toBe('데이터를 불러오지 못했습니다.');
        expect(getApiErrorMessage('그냥 문자열')).toBe('데이터를 불러오지 못했습니다.');
    });

    it('기본 문구를 바꿀 수 있다', () => {
        expect(getApiErrorMessage(null, '이용자를 불러오지 못했습니다.'))
            .toBe('이용자를 불러오지 못했습니다.');
    });
});
