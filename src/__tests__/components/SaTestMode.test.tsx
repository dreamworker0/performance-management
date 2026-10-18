import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SA_TEST_ROLE_KEY } from '../../App';

// 슈퍼관리자 체험 모드 화면 — 역할 선택 드롭다운과 체험 중 상단 띠.
// 서버 쪽 제한(역할 다섯 개·데모 기관·조회 전용)은 api/src/__tests__ 가 지킨다.

const mockAuth = { isSuperAdmin: true };
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => mockAuth }));

const mockGetMyOrganization = vi.fn();
vi.mock('../../lib/api/organizations', () => ({
    getMyOrganization: (...args: unknown[]) => mockGetMyOrganization(...args),
}));

import SaTestModeMenu from '../../components/superAdmin/SaTestModeMenu';
import SaTestModeBanner from '../../components/common/SaTestModeBanner';
import { SA_TEST_ROLE_OPTIONS } from '../../lib/saTestMode';

const originalLocation = window.location;

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockAuth.isSuperAdmin = true;
    mockGetMyOrganization.mockResolvedValue({ name: '테스트 사회복지관' });
    // window.location.href 대입을 가로채 이동 경로를 확인한다.
    Object.defineProperty(window, 'location', {
        value: { ...originalLocation, href: 'http://localhost/super-admin' },
        writable: true,
        configurable: true,
    });
});

afterEach(() => {
    Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
});

describe('SaTestModeMenu — 역할 선택 드롭다운', () => {
    it('처음에는 닫혀 있고, 누르면 다섯 역할과 조회 전용 안내가 보인다', () => {
        render(<SaTestModeMenu />);
        const trigger = screen.getByRole('button', { name: /체험 모드/ });
        expect(trigger).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();

        fireEvent.click(trigger);

        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('menu')).toBeInTheDocument();
        const labels = screen.getAllByRole('menuitem').map((el) => el.textContent);
        expect(labels).toHaveLength(5);
        for (const name of ['관리자', '팀장', '직원', '강사', '영양사']) {
            expect(labels.some((l) => l?.startsWith(name))).toBe(true);
        }
        expect(screen.getByText('데모 기관을 조회 전용으로 둘러봅니다')).toBeInTheDocument();
    });

    it.each([
        ['관리자', 'admin', '/admin'],
        ['팀장', 'teamLeader', '/admin'],
        ['직원', 'employee', '/employee'],
        ['강사', 'instructor', '/employee'],
        ['영양사', 'nutritionist', '/employee'],
    ])('%s을 고르면 역할(%s)을 저장하고 %s로 이동한다', (label, role, path) => {
        render(<SaTestModeMenu />);
        fireEvent.click(screen.getByRole('button', { name: /체험 모드/ }));
        fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(`^${label}`) }));

        expect(localStorage.getItem(SA_TEST_ROLE_KEY)).toBe(role);
        expect(window.location.href).toBe(path);
    });

    it('역할 목록은 서버가 받는 다섯 역할과 같다', () => {
        expect(SA_TEST_ROLE_OPTIONS.map((o) => o.role)).toEqual(['admin', 'teamLeader', 'employee', 'instructor', 'nutritionist']);
    });

    it('열면 첫 항목에 포커스가 가고, 화살표로 옮기고, Escape로 닫으면 버튼으로 돌아간다', async () => {
        render(<SaTestModeMenu />);
        const trigger = screen.getByRole('button', { name: /체험 모드/ });
        fireEvent.click(trigger);

        const items = screen.getAllByRole('menuitem');
        await waitFor(() => expect(items[0]).toHaveFocus());
        fireEvent.keyDown(items[0]!, { key: 'ArrowDown' });
        expect(items[1]).toHaveFocus();
        fireEvent.keyDown(items[1]!, { key: 'ArrowUp' });
        fireEvent.keyDown(items[0]!, { key: 'ArrowUp' });
        expect(items[4]).toHaveFocus();

        fireEvent.keyDown(items[4]!, { key: 'Escape' });
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
        expect(localStorage.getItem(SA_TEST_ROLE_KEY)).toBeNull();
    });

    it('바깥을 누르면 아무것도 저장하지 않고 닫힌다', () => {
        render(<div><SaTestModeMenu /><p>바깥</p></div>);
        fireEvent.click(screen.getByRole('button', { name: /체험 모드/ }));
        fireEvent.mouseDown(screen.getByText('바깥'));

        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(localStorage.getItem(SA_TEST_ROLE_KEY)).toBeNull();
    });
});

describe('SaTestModeBanner — 체험 중 상단 띠', () => {
    it('체험 중이 아니면 아무것도 그리지 않고 기관도 조회하지 않는다', () => {
        const { container } = render(<SaTestModeBanner />);
        expect(container).toBeEmptyDOMElement();
        expect(mockGetMyOrganization).not.toHaveBeenCalled();
    });

    it('슈퍼관리자가 아니면 키가 남아 있어도 띄우지 않는다', () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'admin');
        mockAuth.isSuperAdmin = false;
        const { container } = render(<SaTestModeBanner />);
        expect(container).toBeEmptyDOMElement();
    });

    it('체험 중이면 기관명·역할·조회 전용을 띄운다', async () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'teamLeader');
        render(<SaTestModeBanner />);

        expect(screen.getByRole('region', { name: '체험 모드 안내' })).toBeInTheDocument();
        await waitFor(() =>
            expect(screen.getByTestId('sa-test-banner-text')).toHaveTextContent('체험 모드 · 테스트 사회복지관 · 팀장 · 조회 전용'),
        );
    });

    it('기관 정보를 못 받으면(데모 기관 미설정 503 등) 기관명만 빼고 띄운다', async () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'nutritionist');
        mockGetMyOrganization.mockRejectedValue(Object.assign(new Error('데모 기관 없음'), { status: 503 }));
        render(<SaTestModeBanner />);

        await waitFor(() => expect(mockGetMyOrganization).toHaveBeenCalled());
        expect(screen.getByTestId('sa-test-banner-text')).toHaveTextContent(/^체험 모드 · 영양사 · 조회 전용$/);
        expect(screen.getByRole('button', { name: '나가기' })).toBeInTheDocument();
    });

    it('[나가기]는 체험 역할을 지우고 슈퍼관리자 화면으로 돌아간다', async () => {
        localStorage.setItem(SA_TEST_ROLE_KEY, 'employee');
        render(<SaTestModeBanner />);

        fireEvent.click(screen.getByRole('button', { name: '나가기' }));

        expect(localStorage.getItem(SA_TEST_ROLE_KEY)).toBeNull();
        expect(window.location.href).toBe('/super-admin');
        await waitFor(() => expect(mockGetMyOrganization).toHaveBeenCalled());
    });
});
