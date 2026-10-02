import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MatrixPanel } from '../../components/admin/EnrollmentMatrixPanel';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetAttendanceMatrix = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getAttendanceMatrix: (...a: unknown[]) => mockGetAttendanceMatrix(...a),
}));
vi.mock('../../lib/holidayApi', () => ({ fetchPublicHolidays: () => Promise.resolve([]) }));

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.clearAllMocks();
  // 패널은 오늘이 속한 달을 기본으로 연다 — 날짜를 고정하지 않으면 10월이 되자마자 "9월" 단언이 깨진다.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 15));
  mockGetAttendanceMatrix.mockResolvedValue({
    year: 2026,
    month: 9,
    daysInMonth: 30,
    rows: [{
      client: { id: 'c1', clientNumber: 'G-1', name: '권민지' },
      cells: Array.from({ length: 30 }, () => 0),
      rowTotal: 0,
    }],
    colTotals: Array.from({ length: 30 }, () => 0),
    grandTotal: 0,
  });
});

// 종이에 찍어 파일철에 넣는 문서다 — 어느 프로그램의 출석부인지 종이에서 알 수 있어야 한다.
describe('MatrixPanel — 출석부 인쇄', () => {
  it('인쇄용 머리글에 세부 프로그램 이름과 연월이 들어간다', async () => {
    render(<MatrixPanel categoryId="cat-1" categoryName="무료급식-배달급식" />);
    await screen.findByText('권민지');

    const title = document.querySelector('.print-title');
    expect(title?.textContent).toContain('무료급식-배달급식');
    expect(title?.textContent).toContain('9월');
  });

  it('머리글은 화면에서는 감춘다 — 인쇄할 때만 나온다', async () => {
    render(<MatrixPanel categoryId="cat-1" categoryName="무료급식-배달급식" />);
    await screen.findByText('권민지');

    expect(document.querySelector('.print-title')?.className).toContain('hidden');
  });

  // 가로로만 고정돼 있어 인쇄 창에서 방향을 고를 수 없었다 — 세로로도 뽑을 수 있게 한다.
  it('세로·가로 중 고른 방향으로 용지를 잡고 인쇄한다', async () => {
    const print = vi.fn();
    vi.stubGlobal('print', print);
    render(<MatrixPanel categoryId="cat-1" categoryName="무료급식-배달급식" />);
    await screen.findByText('권민지');

    const pageRule = () => Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('');

    fireEvent.click(screen.getByRole('button', { name: /세로 인쇄/ }));
    expect(pageRule()).toContain('size: A4 portrait');
    expect(print).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /가로 인쇄/ }));
    expect(pageRule()).toContain('size: A4 landscape');
    expect(print).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });

  it('이름을 주지 않아도 머리글이 비지 않는다', async () => {
    render(<MatrixPanel categoryId="cat-1" />);
    await screen.findByText('권민지');

    expect(document.querySelector('.print-title')?.textContent).toContain('출석부');
  });
});
