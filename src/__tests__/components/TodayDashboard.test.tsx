import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import TodayDashboard from '../../components/employee/TodayDashboard';

// 1. Navigation 모킹
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
    const actual = await vi.importActual<Record<string, unknown>>('react-router-dom');
    return {
        ...actual,
        useNavigate: () => mockNavigate,
    };
});

// 2. Auth 모킹
vi.mock('../../hooks/useAuth', () => ({
    useAuth: () => ({
        user: { uid: 'test-user-123' },
        userData: { name: '홍길동' },
    }),
}));

describe('TodayDashboard', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('사용자 이름 환영 문구가 올바르게 표시된다', () => {
        render(
            <MemoryRouter>
                <TodayDashboard />
            </MemoryRouter>
        );
        expect(screen.getByText('안녕하세요, 홍길동님')).toBeInTheDocument();
    });

    it('실적관리 4대 영역 카드가 모두 렌더링된다', () => {
        render(
            <MemoryRouter>
                <TodayDashboard />
            </MemoryRouter>
        );
        expect(screen.getByText('프로그램 참여')).toBeInTheDocument();
        expect(screen.getByText('상담')).toBeInTheDocument();
        expect(screen.getByText('급식·식사')).toBeInTheDocument();
        expect(screen.getByText('방문·재가')).toBeInTheDocument();
    });

    it('실적 입력하기 버튼 클릭 시 입력 페이지로 이동한다', () => {
        render(
            <MemoryRouter>
                <TodayDashboard />
            </MemoryRouter>
        );
        const inputBtn = screen.getByRole('button', { name: /실적 입력하기/ });
        expect(inputBtn).toBeInTheDocument();
        
        fireEvent.click(inputBtn);
        expect(mockNavigate).toHaveBeenCalledWith('/employee/input');
    });

    it('최근 입력 실적 영역이 올바르게 표시된다', () => {
        render(
            <MemoryRouter>
                <TodayDashboard />
            </MemoryRouter>
        );
        expect(screen.getByText('최근 입력 실적이 여기에 표시됩니다.')).toBeInTheDocument();
    });
});
