/**
 * LoginPage — 로그인 실패 안내.
 *
 * 로그인 실패 문구가 화면에만 뜨고 스크린리더에는 알려지지 않았다(2026-11-14 PR #301 인터페이스 리뷰).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

const mockSignIn = vi.fn();
vi.mock('../../lib/auth', () => ({ signInWithGoogle: (...a: unknown[]) => mockSignIn(...a) }));

import LoginPage from '../../components/auth/LoginPage';

function renderPage() {
    return render(
        <HelmetProvider>
            <MemoryRouter initialEntries={['/login']}>
                <LoginPage />
            </MemoryRouter>
        </HelmetProvider>,
    );
}

describe('LoginPage', () => {
    beforeEach(() => {
        mockSignIn.mockReset();
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('처음에는 오류 안내가 없다', () => {
        renderPage();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('로그인에 실패하면 스크린리더가 바로 읽도록 alert로 알린다', async () => {
        mockSignIn.mockRejectedValue({ code: 'auth/user-disabled' });
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /Google로 로그인/ }));
        expect(await screen.findByRole('alert')).toHaveTextContent('계정이 비활성화되었습니다.');
    });
});
