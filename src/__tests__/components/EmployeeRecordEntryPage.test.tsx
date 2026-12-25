import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const records = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock('../../components/admin/hooks/useRecordEntry', () => ({
  useRecordEntry: () => ({
    categories: [], records: records.list, loadingCats: false, isOnline: true, queue: [], syncing: false,
    syncAll: vi.fn(), fetchRecords: vi.fn(), handleDelete: vi.fn(),
  }),
}));
vi.mock('../../hooks/useConfirm', () => ({ useConfirm: () => ({ confirm: vi.fn() }) }));
vi.mock('../../components/admin/RecordCreatePanel', () => ({ default: () => null }));
vi.mock('../../components/admin/RecordDetailPanel', () => ({ default: () => null }));

import EmployeeRecordEntryPage from '../../components/employee/EmployeeRecordEntryPage';

/** 화면과 같은 방식(기기 현지 날짜)으로 오늘을 만든다. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('EmployeeRecordEntryPage — 오늘 등록한 실적', () => {
  // 미지정을 무료로 보여 주면 무료로 확정된 실적과 구분되지 않는다.
  it.each([[true, '유료'], [false, '무료'], [null, '미지정']] as const)('유료/무료 %s 는 "%s"로 보여 준다', (isPaid, label) => {
    records.list = [{
      id: 'r1', date: `${today()}T00:00:00.000Z`, session: 2, recordType: 'INDIVIDUAL', isPaid,
      client: { id: 'c1', name: '김이용', clientNumber: 'A-1' }, category: { id: 'k1', name: '요리교실', path: '요리교실' },
    }];
    render(<MemoryRouter><EmployeeRecordEntryPage /></MemoryRouter>);
    if (!screen.queryByText('김이용')) fireEvent.click(screen.getByRole('button', { name: /오늘/ }));

    expect(screen.getByText(`요리교실 · ${label} · 2회차`)).toBeInTheDocument();
  });
});
