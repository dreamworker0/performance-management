import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// 1. Navigation 모킹
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('react-router-dom');
    return {
        ...actual,
        useNavigate: () => mockNavigate,
    };
});

// 2. Auth 모킹 (로그인 사용자 uid = test-user-123)
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'test-user-123' },
        userData: { name: '홍길동' },
    }),
}));

// 3. 실적 API 모킹
const mockGetPerformanceRecords = vi.fn();
vi.mock('../../lib/api/performance', () => ({
    getPerformanceRecords: (...args: unknown[]) => mockGetPerformanceRecords(...args),
}));

import TodayDashboard from '../../components/employee/TodayDashboard';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rec(p: Record<string, any>) {
    return {
        id: 'x',
        organizationId: 'o',
        categoryId: 'c',
        date: '2026-07-06',
        session: 1,
        recordType: 'INDIVIDUAL',
        clientId: null,
        participantUserId: null,
        partnerId: null,
        headCount: null,
        freeMaleCount: null,
        freeFemaleCount: null,
        paidMaleCount: null,
        paidFemaleCount: null,
        extraValues: null,
        isPaid: null,
        note: null,
        createdById: 'test-user-123',
        createdAt: '2026-07-06T01:00:00.000Z',
        ...p,
    };
}

function renderDash() {
    return render(
        <MemoryRouter>
            <TodayDashboard />
        </MemoryRouter>,
    );
}

describe('TodayDashboard', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockGetPerformanceRecords.mockResolvedValue([]);
    });

    it('사용자 이름 환영 문구가 표시된다', () => {
        renderDash();
        expect(screen.getByText('안녕하세요, 홍길동님')).toBeInTheDocument();
    });

    it('오늘 요약(KPI·유형 칩·리스트)이 표시된다', async () => {
        mockGetPerformanceRecords.mockResolvedValue([
            rec({ id: 'r1', clientId: 'c1', client: { id: 'c1', clientNumber: '1', name: '김복지' }, category: { id: 'c', name: '어르신 체조', path: '/' } }),
            rec({ id: 'r2', recordType: 'PARTNER', partnerId: 'p1', headCount: 20, partner: { id: 'p1', name: '행복단체' }, category: { id: 'c2', name: '단체후원', path: '/' } }),
        ]);
        renderDash();

        // KPI: 등록 2건 / 수혜 21명(1 + 20)
        const regCard = (await screen.findByText('오늘 등록')).parentElement!;
        expect(regCard).toHaveTextContent('2건');
        const benCard = screen.getByText('수혜 인원').parentElement!;
        expect(benCard).toHaveTextContent('21명');

        // 유형별 칩
        expect(screen.getByText('개별 1')).toBeInTheDocument();
        expect(screen.getByText('단체 1')).toBeInTheDocument();

        // 리스트: 사업명 + 대상
        expect(screen.getByText('어르신 체조')).toBeInTheDocument();
        expect(screen.getByText('단체후원')).toBeInTheDocument();
        expect(screen.getByText(/김복지/)).toBeInTheDocument();
        expect(screen.getByText(/행복단체/)).toBeInTheDocument();
    });

    it('실적 입력하기 버튼 클릭 시 입력 페이지로 이동한다', async () => {
        renderDash();
        const inputBtn = await screen.findByRole('button', { name: /실적 입력하기/ });
        fireEvent.click(inputBtn);
        expect(mockNavigate).toHaveBeenCalledWith('/employee/input');
    });

    it('오늘 입력한 실적이 없으면 빈 상태 안내가 표시된다', async () => {
        renderDash();
        expect(await screen.findByText('아직 오늘 입력한 실적이 없습니다.')).toBeInTheDocument();
    });
});
