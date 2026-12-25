import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { AgeStatRow } from '../../lib/api/statistics';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { uid: 'u1' } }) }));

// 기관 이름을 아직 못 받았거나 못 불러온 상태가 기본이다(null) — 그때는 '기관 전체'로 둔다.
let mockOrganization: { name: string } | null = null;
vi.mock('../../hooks/useMyOrganization', () => ({
  useMyOrganization: () => ({ organization: mockOrganization, loading: false, refresh: vi.fn() }),
}));

const mockGetAgeStats = vi.fn();
vi.mock('../../lib/api/statistics', () => ({
  getAgeStats: (...a: unknown[]) => mockGetAgeStats(...a),
}));

const mockDownloadAgeStatsExcel = vi.fn();
vi.mock('../../lib/excelExport', () => ({
  downloadAgeStatsExcel: (...a: unknown[]) => mockDownloadAgeStatsExcel(...a),
}));

import AgeStatsTab from '../../components/admin/statistics/AgeStatsTab';

function row(over: Partial<AgeStatRow> & { name: string; path: string }): AgeStatRow {
  return {
    categoryId: over.name,
    ageBand: '70대',
    uniquePaidMale: 1, uniquePaidFemale: 1, uniqueFreeMale: 18, uniqueFreeFemale: 35, uniqueTotal: 55,
    totalPaidMale: 1, totalPaidFemale: 1, totalFreeMale: 200, totalFreeFemale: 425, total: 627,
    ...over,
  } as unknown as AgeStatRow;
}

// 서버는 "기관별"(0단계) 행에 이름 '기관 전체'를 붙이지만, 경로는 처음 만난 세부사업의 것을 그대로 둔다.
const ORG_ROW = row({ categoryId: '기관 전체', name: '기관 전체', path: '/곁에있기과/사례관리/등록' } as never);

function renderTab() {
  render(
    <AgeStatsTab
      tree={[]}
      startDate="2026-01-01"
      endDate="2026-12-31"
      expanded={new Set()}
      onToggle={vi.fn()}
      levelLabels={['팀명', '기능', '사업명', '중분류', '세부분류']}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockOrganization = null;
  mockGetAgeStats.mockResolvedValue({
    rows: [row({ name: '등록', path: '/곁에있기과/사례관리/등록' })],
    groupsByDepth: { 0: [ORG_ROW] },
  });
  mockDownloadAgeStatsExcel.mockResolvedValue(true);
});

describe('AgeStatsTab — 기관별 집계', () => {
  it('머리글과 본문 칸이 맞는다 — 기관 칸에 "기관 전체", 나이대 칸에 나이대', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '기관별' }));

    const cells = await waitFor(() => {
      const tr = screen.getByText('70대').closest('tr')!;
      return Array.from(tr.querySelectorAll('td')).map((td) => td.textContent);
    });
    // 기관 · 나이대 · 실인원 5칸 · 연인원 5칸 = 12칸 (예전에는 기관 칸이 빠져 한 칸씩 밀렸다)
    expect(cells).toHaveLength(12);
    expect(cells[0]).toBe('기관 전체');
    expect(cells[1]).toBe('70대');
    expect(cells[11]).toBe('627'); // 연인원 계
  });

  it('엑셀 집계표의 기관 칸에 부서명이 아니라 "기관 전체"를 넣는다', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '기관별' }));
    await screen.findByText('70대');

    fireEvent.click(screen.getByRole('button', { name: /엑셀 집계표 내보내기/ }));

    await waitFor(() => expect(mockDownloadAgeStatsExcel).toHaveBeenCalled());
    const entries = mockDownloadAgeStatsExcel.mock.calls[0]![0] as Array<{ row: { categoryPath: string } }>;
    expect(entries[0]!.row.categoryPath.split('/').filter(Boolean)[0]).toBe('기관 전체');
  });

  // 2026-10-10 현장 요청 — "기관 전체"보다 우리 기관 이름(예: 방화11종합사회복지관)이 보고서에 맞다.
  it('기관 이름을 알면 기관 칸에 "기관 전체" 대신 기관 이름을 적는다 — 화면과 엑셀 모두', async () => {
    mockOrganization = { name: '방화11종합사회복지관' };
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: '기관별' }));

    const cells = await waitFor(() => {
      const tr = screen.getByText('70대').closest('tr')!;
      return Array.from(tr.querySelectorAll('td')).map((td) => td.textContent);
    });
    expect(cells[0]).toBe('방화11종합사회복지관');

    fireEvent.click(screen.getByRole('button', { name: /엑셀 집계표 내보내기/ }));
    await waitFor(() => expect(mockDownloadAgeStatsExcel).toHaveBeenCalled());
    const entries = mockDownloadAgeStatsExcel.mock.calls[0]![0] as Array<{ row: { categoryPath: string } }>;
    expect(entries[0]!.row.categoryPath.split('/').filter(Boolean)[0]).toBe('방화11종합사회복지관');
  });
});

describe('AgeStatsTab — 유료/무료 미지정', () => {
  const headers = () => screen.getAllByRole('columnheader').map((th) => th.textContent);

  it('미지정이 없으면 칸을 늘리지 않는다', async () => {
    renderTab();
    await screen.findByText('70대');
    expect(headers()).not.toContain('미지정남');
  });

  it('있으면 무료 뒤에 따로 보여 주고 칸이 어긋나지 않는다', async () => {
    mockGetAgeStats.mockResolvedValue({
      rows: [row({
        name: '등록', path: '/곁에있기과/사례관리/등록',
        uniqueUnsetMale: 2, uniqueUnsetFemale: 3, totalUnsetMale: 11, totalUnsetFemale: 12, total: 650,
      })],
      groupsByDepth: {},
    });
    renderTab();
    const tr = (await screen.findByText('70대')).closest('tr')!;
    const cells = Array.from(tr.querySelectorAll('td')).map((td) => td.textContent);
    expect(cells.slice(-14)).toEqual(['1', '1', '18', '35', '2', '3', '55', '1', '1', '200', '425', '11', '12', '650']);
    expect(headers().filter((h) => h === '미지정남')).toHaveLength(2);
    // 모든 줄(소계·합계 포함)의 칸 수가 같다
    const widths = Array.from(tr.closest('table')!.querySelectorAll('tbody tr, tfoot tr'))
      .map((r) => Array.from(r.children).reduce((n, td) => n + (td as HTMLTableCellElement).colSpan, 0));
    expect(new Set(widths).size).toBe(1);
  });
});
