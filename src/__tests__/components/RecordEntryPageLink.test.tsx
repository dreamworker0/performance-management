import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

const mockGetRecords = vi.fn().mockResolvedValue([]);
vi.mock('../../lib/api/performance', async (orig) => ({
  ...(await orig<object>()),
  getPerformanceRecords: (...a: unknown[]) => mockGetRecords(...a),
  getPerformanceRecordCounts: vi.fn().mockResolvedValue(null),
}));
vi.mock('../../lib/api/categories', async (orig) => ({
  ...(await orig<object>()),
  getCategories: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../hooks/useFiscalYear', () => ({
  useFiscalYear: () => ({ year: 2026, setYear: vi.fn(), currentYear: 2026, availableYears: [2026] }),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ userData: { role: 'admin' }, user: null }) }));

import RecordEntryPage from '../../components/admin/RecordEntryPage';

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname + search}</output>;
}

describe('RecordEntryPage — 현황판에서 넘어온 조건', () => {
  it('미지정만 보기로 열고, 새로고침 때 되살아나지 않게 주소에서는 지운다', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/records?paid=unset&from=2026-03-01&to=2026-03-31']}>
        <RecordEntryPage />
        <Where />
      </MemoryRouter>,
    );

    expect(screen.getByRole('checkbox', { name: /유료\/무료 미지정만 보기/ })).toBeChecked();
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/admin\/records$/));
    expect(mockGetRecords).toHaveBeenCalledWith(
      expect.objectContaining({ from: '2026-03-01', to: '2026-03-31', paid: 'unset' }),
    );
    expect(screen.getByRole('checkbox', { name: /유료\/무료 미지정만 보기/ })).toBeChecked();
  });
});
