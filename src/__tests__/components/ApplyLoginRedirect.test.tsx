/**
 * ApplyLoginRedirect — 비로그인 방문자의 /apply를 로그인 화면으로 돌린다.
 *
 * 2026-07-06 신청 접수가 REST로 옮겨지며 서버가 로그인 토큰을 요구하게 됐는데,
 * 공개 경로(lightEntry)는 신청서를 그대로 보여줬다. 비로그인 방문자는 서류까지 다 채운 뒤
 * "신청 중 오류가 발생했습니다"만 보고 막혔다(2026-11-02 방아골종합사회복지관 신청 실패).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ApplyLoginRedirect from '../../components/auth/ApplyLoginRedirect';
import { consumePostLoginPath } from '../../lib/postLoginRedirect';

function LoginProbe() {
    const location = useLocation();
    const state = location.state as { from?: string } | null;
    return <p>로그인 화면 from={state?.from ?? '-'}</p>;
}

const read = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');

describe('ApplyLoginRedirect', () => {
    beforeEach(() => sessionStorage.clear());

    it('로그인 화면으로 보내고, 로그인 뒤 신청서로 돌아오도록 기억한다', () => {
        render(
            <MemoryRouter initialEntries={['/apply']}>
                <Routes>
                    <Route path="/apply" element={<ApplyLoginRedirect />} />
                    <Route path="/login" element={<LoginProbe />} />
                </Routes>
            </MemoryRouter>,
        );

        expect(screen.getByText('로그인 화면 from=apply')).toBeInTheDocument();
        expect(consumePostLoginPath('/login')).toBe('/apply');
    });

    it('공개 경로의 /apply는 신청서가 아니라 로그인 안내로 이어진다', () => {
        const src = read('src/lightEntry.tsx');
        expect(src).toMatch(/<Route path="\/apply" element={<ApplyLoginRedirect \/>} \/>/);
        expect(src).not.toContain('OrgApplicationPage');
    });

    it('팝업 로그인(lightEntry)과 리다이렉트 로그인(main.tsx) 양쪽에서 복귀 경로를 소비한다', () => {
        expect(read('src/lightEntry.tsx')).toContain('consumePostLoginPath');
        expect(read('src/main.tsx')).toContain('consumePostLoginPath');
    });
});
