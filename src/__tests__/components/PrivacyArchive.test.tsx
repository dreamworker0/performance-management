import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// 이전 처리방침 열람 — 개인정보위 작성지침은 정보주체가 변경 전·후를 비교할 수 있게
// 이전 판을 공개하라고 권장한다. 이전 판은 동결본이고, 현재 판과 서로 링크로 오간다.
vi.mock('../../components/common/SEOHead', () => ({ default: () => null }));

import PrivacyPage from '../../components/auth/PrivacyPage';
import Privacy20260728 from '../../components/auth/privacyArchive/Privacy20260728';
import Privacy20261012 from '../../components/auth/privacyArchive/Privacy20261012';

describe('이전 개인정보 처리방침', () => {
    it('현재 처리방침에서 이전 판(2026.7.28 시행)으로 가는 링크가 있다', () => {
        render(<MemoryRouter><PrivacyPage /></MemoryRouter>);
        const link = screen.getByRole('link', { name: /이전 개인정보 처리방침 보기/ });
        expect(link).toHaveAttribute('href', '/privacy/2026-07-28');
    });

    it('이전 판은 7월 28일 시행본임을 알리고 현재 판으로 돌아가는 링크를 준다', () => {
        render(<MemoryRouter><Privacy20260728 /></MemoryRouter>);

        expect(screen.getByRole('note')).toHaveTextContent('2026년 7월 28일 시행본');
        expect(screen.getByRole('link', { name: '현재 개인정보 처리방침 보기' })).toHaveAttribute('href', '/privacy');
        expect(screen.getByText('시행일: 2026년 7월 28일')).toBeInTheDocument();
    });

    it('이전 판 본문은 당시 문구 그대로다 — 개정으로 바뀐 문장이 남아 있다', () => {
        render(<MemoryRouter><Privacy20260728 /></MemoryRouter>);

        // 10/12 개정에서 고친 문장. 이전 판에는 그대로 있어야 비교가 된다.
        expect(screen.getAllByText(/기관 삭제 시 해당 기관의 모든/).length).toBeGreaterThan(0);
        // 10/12 개정에서 새로 생긴 조항은 이전 판에 없다.
        expect(screen.queryByText(/제10조 \(개인정보 자동 수집 장치/)).toBeNull();
    });
});

describe('2027년 1월 4일 개정', () => {
    it('현재 판은 시행일·직전 판 링크·보호책임자 연락처를 보여준다', () => {
        render(<MemoryRouter><PrivacyPage /></MemoryRouter>);

        expect(screen.getByText('시행일: 2027년 1월 4일')).toBeInTheDocument();
        expect(screen.getByText(/1월 4일 전까지는 2026년 10월 12일 시행본이 적용됩니다/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /직전 처리방침 보기/ })).toHaveAttribute('href', '/privacy/2026-10-12');
        expect(screen.getByRole('heading', { name: /개인정보 보호책임자/ })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /@/ }).getAttribute('href')).toMatch(/^mailto:/);
    });

    it('10월 12일 시행본은 당시 문구 그대로다', () => {
        render(<MemoryRouter><Privacy20261012 /></MemoryRouter>);

        expect(screen.getByRole('note')).toHaveTextContent('2026년 10월 12일 시행본');
        expect(screen.getByRole('link', { name: '현재 개인정보 처리방침 보기' })).toHaveAttribute('href', '/privacy');
        expect(screen.getByText('시행일: 2026년 10월 12일')).toBeInTheDocument();
        expect(screen.getByText(/소득 구간, 장애 정보 등 민감정보/)).toBeInTheDocument();
        expect(screen.queryByText(/제11조/)).toBeNull();
    });
});
