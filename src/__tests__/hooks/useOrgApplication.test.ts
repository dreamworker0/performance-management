/**
 * useOrgApplication.test.ts — formatPhoneNumber 유틸 + 제출 실패 문구
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mockSubmit = vi.fn();
vi.mock('../../lib/firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../../lib/api/organizations', () => ({
    submitOrgApplication: (...a: unknown[]) => mockSubmit(...a),
}));

import useOrgApplication, { formatPhoneNumber } from '../../hooks/useOrgApplication';

describe('formatPhoneNumber', () => {
    it('숫자만 추출하여 포맷', () => {
        expect(formatPhoneNumber('01012345678')).toBe('010-1234-5678');
    });

    it('3자리 이하는 그대로', () => {
        expect(formatPhoneNumber('010')).toBe('010');
        expect(formatPhoneNumber('01')).toBe('01');
    });

    it('4~7자리는 앞 3자리-나머지', () => {
        expect(formatPhoneNumber('0101234')).toBe('010-1234');
    });

    it('비숫자 문자 제거', () => {
        expect(formatPhoneNumber('010-1234-5678')).toBe('010-1234-5678');
        expect(formatPhoneNumber('abc010def1234ghi5678')).toBe('010-1234-5678');
    });

    it('11자리 초과는 잘림', () => {
        expect(formatPhoneNumber('010123456789999')).toBe('010-1234-5678');
    });

    it('빈 문자열', () => {
        expect(formatPhoneNumber('')).toBe('');
    });
});

describe('useOrgApplication 제출 실패 문구', () => {
    beforeEach(() => {
        mockSubmit.mockReset();
        URL.createObjectURL = vi.fn(() => 'blob:preview');
    });

    async function submitFilledForm() {
        const { result } = renderHook(() => useOrgApplication());
        const change = (name: string, value: string) =>
            act(() => result.current.handleChange({ target: { name, value } } as React.ChangeEvent<HTMLInputElement>));
        change('applicantName', '홍길동');
        change('applicantEmail', 'a@example.com');
        change('orgName', '새복지관');
        change('applicantPhone', '010-1234-5678'); // 알림톡 받을 휴대폰은 필수
        const pdf = new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' });
        act(() => result.current.handleImageChange({ target: { files: [pdf] } } as unknown as React.ChangeEvent<HTMLInputElement>));
        await act(async () => {
            await result.current.handleSubmit({ preventDefault: () => {} } as React.FormEvent<HTMLFormElement>);
        });
        return result;
    }

    // 2026-11-02 — 비로그인 제출이 "신청 중 오류가 발생했습니다"로만 보여 원인을 알 수 없었다.
    it('로그인이 없어 실패하면 로그인하라고 알려준다', async () => {
        mockSubmit.mockRejectedValueOnce(new Error('로그인이 필요합니다.'));
        const result = await submitFilledForm();
        expect(mockSubmit).toHaveBeenCalledTimes(1);
        expect(result.current.error).toBe('로그인이 만료되어 신청서를 보내지 못했습니다. 다시 로그인한 뒤 입력한 내용과 첨부 서류를 새로 넣어 신청해주세요.');
    });

    it('세션 만료(401)도 같은 안내를 보여준다', async () => {
        mockSubmit.mockRejectedValueOnce(new Error('세션이 만료되었습니다. 다시 로그인해주세요.'));
        const result = await submitFilledForm();
        expect(result.current.error).toBe('로그인이 만료되어 신청서를 보내지 못했습니다. 다시 로그인한 뒤 입력한 내용과 첨부 서류를 새로 넣어 신청해주세요.');
    });

    it('그 밖의 실패는 기존 일반 문구를 유지한다', async () => {
        mockSubmit.mockRejectedValueOnce(new Error('요청에 실패했습니다.'));
        const result = await submitFilledForm();
        expect(result.current.error).toBe('신청 중 오류가 발생했습니다. 다시 시도해주세요.');
    });
});
