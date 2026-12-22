/**
 * OrgApplicationPage — 기관 사용 신청서 화면 검사.
 *
 * 2026-11-02 비로그인 /apply가 로그인 화면으로 바뀌면서 E2E(e2e/org-application.spec.ts)는
 * 신청서를 열 수 없게 됐다 — E2E는 Google 팝업 로그인을 자동화하지 못한다(e2e/auth.setup.ts).
 * 그래서 E2E가 하던 신청서 자체의 검사를 여기로 옮겼다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';

vi.mock('../../lib/firebase', () => ({ auth: { currentUser: null } }));
vi.mock('../../lib/api/organizations', () => ({ submitOrgApplication: vi.fn() }));

import OrgApplicationPage from '../../components/auth/OrgApplicationPage';

function renderPage() {
    return render(
        <HelmetProvider>
            <MemoryRouter initialEntries={['/apply']}>
                <Routes>
                    <Route path="/apply" element={<OrgApplicationPage />} />
                    <Route path="/" element={<p>첫 화면</p>} />
                </Routes>
            </MemoryRouter>
        </HelmetProvider>,
    );
}

const form = () => screen.getByRole('button', { name: '신청하기' }).closest('form')!;
const checkAgreements = () => {
    for (const box of screen.getAllByRole('checkbox')) fireEvent.click(box);
};

describe('OrgApplicationPage', () => {
    beforeEach(() => {
        URL.createObjectURL = vi.fn(() => 'blob:preview');
    });

    it('신청서의 필수 입력과 서류 업로드 영역이 보인다', () => {
        renderPage();
        expect(screen.getByPlaceholderText('홍길동')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('○○복지관')).toBeInTheDocument();
        expect(screen.getByText('클릭 또는 드래그하여 업로드')).toBeInTheDocument();
    });

    it('필수 항목이 비어 있으면 제출하지 않고 알려준다', () => {
        renderPage();
        checkAgreements();
        fireEvent.submit(form());
        expect(screen.getByText('필수 항목을 모두 입력해주세요.')).toBeInTheDocument();
    });

    it('제출 오류는 스크린리더가 바로 읽도록 alert로 알린다', () => {
        // 오류 상자는 제출 버튼보다 위(약관 동의 위)에 뜬다 — 화면을 보지 못하면 실패를 알 길이 없었다.
        renderPage();
        checkAgreements();
        fireEvent.submit(form());
        expect(screen.getByRole('alert')).toHaveTextContent('필수 항목을 모두 입력해주세요.');
    });

    it('증빙서류 없이 제출하면 업로드하라고 알려준다', () => {
        renderPage();
        fireEvent.change(screen.getByPlaceholderText('홍길동'), { target: { value: '홍길동' } });
        fireEvent.change(screen.getByPlaceholderText('example@email.com'), { target: { value: 'a@example.com' } });
        fireEvent.change(screen.getByPlaceholderText('○○복지관'), { target: { value: '새복지관' } });
        fireEvent.change(screen.getByPlaceholderText('010-0000-0000'), { target: { value: '01012345678' } });
        checkAgreements();
        fireEvent.submit(form());
        expect(screen.getByText('비영리 증빙서류를 업로드해주세요.')).toBeInTheDocument();
    });

    it('전화번호를 자동으로 000-0000-0000 형태로 맞춘다', () => {
        renderPage();
        const phone = screen.getByPlaceholderText('010-0000-0000');
        fireEvent.change(phone, { target: { value: '01012345678' } });
        expect(phone).toHaveValue('010-1234-5678');
    });

    it('휴대폰 번호는 필수이고 카카오톡 안내가 칸에 연결돼 있다', () => {
        // 승인 안내 알림톡이 이 번호로 간다 — 비워 두면 서버가 400으로 막아 원인 모를 오류가 났다.
        renderPage();
        const phone = screen.getByLabelText(/휴대폰 번호/);
        expect(phone).toBeRequired();
        expect(phone).toHaveAccessibleDescription(/카카오톡을 쓰는 휴대폰 번호/);
    });

    it('사무실 유선 번호를 적으면 제출하지 않고 휴대폰 번호를 달라고 알려준다', () => {
        const fill = (placeholder: string, value: string) =>
            fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
        for (const landline of ['0212345678', '0612345678', '07012345678', '15881234']) {
            const { unmount } = renderPage();
            fill('홍길동', '홍길동');
            fill('example@email.com', 'a@example.com');
            fill('○○복지관', '새복지관');
            fill('010-0000-0000', landline);
            checkAgreements();
            fireEvent.submit(form());
            expect(screen.getByRole('alert')).toHaveTextContent('카카오톡을 받을 휴대폰 번호');
            unmount();
        }
    });

    it('돌아가기 버튼은 첫 화면으로 보낸다', () => {
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: /돌아가기/ }));
        expect(screen.getByText('첫 화면')).toBeInTheDocument();
    });

    it('이메일은 형식 검사를 받는 필수 입력이다', () => {
        renderPage();
        const email = screen.getByPlaceholderText('example@email.com');
        expect(email).toHaveAttribute('type', 'email');
        expect(email).toBeRequired();
    });

    it('약관에 모두 동의하기 전에는 제출 버튼이 비활성화된다', () => {
        renderPage();
        const submit = screen.getByRole('button', { name: '신청하기' });
        expect(submit).toBeDisabled();
        fireEvent.click(screen.getAllByRole('checkbox')[0]!);
        expect(submit).toBeDisabled();
        fireEvent.click(screen.getAllByRole('checkbox')[1]!);
        expect(submit).toBeEnabled();
    });

    it('체크박스를 뺀 입력 필드는 모두 식별 가능한 이름을 가진다', () => {
        const { container } = renderPage();
        const fields = container.querySelectorAll('input:not([type="checkbox"]):not([type="file"]), textarea');
        expect(fields.length).toBeGreaterThan(0);
        for (const field of fields) {
            const named = field.id || field.getAttribute('aria-label') || field.getAttribute('placeholder') || field.getAttribute('name');
            expect(named).toBeTruthy();
        }
    });
});
