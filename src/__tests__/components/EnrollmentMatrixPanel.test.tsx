import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MatrixPanel } from '../../components/admin/EnrollmentMatrixPanel';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));

const mockGetAttendanceMatrix = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  getAttendanceMatrix: (...a: unknown[]) => mockGetAttendanceMatrix(...a),
}));
vi.mock('../../lib/holidayApi', () => ({ fetchPublicHolidays: () => Promise.resolve([]) }));

beforeEach(() => {
  vi.clearAllMocks();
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

  it('이름을 주지 않아도 머리글이 비지 않는다', async () => {
    render(<MatrixPanel categoryId="cat-1" />);
    await screen.findByText('권민지');

    expect(document.querySelector('.print-title')?.textContent).toContain('출석부');
  });
});
