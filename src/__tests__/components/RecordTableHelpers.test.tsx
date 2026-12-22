import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RecordRow, SortableHeaderCell } from '../../components/admin/RecordTableHelpers';
import type { PerformanceRecord, RecordType } from '../../types/performance';

function makeRecord(over: Partial<PerformanceRecord>): PerformanceRecord {
  return {
    id: 'r1',
    organizationId: 'org-1',
    categoryId: 'cat-1',
    date: '2026-01-31',
    session: 1,
    recordType: 'INDIVIDUAL' as RecordType,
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
    createdById: 'u1',
    createdAt: '2026-01-31T00:00:00.000Z',
    category: { id: 'cat-1', name: '직원전문성-직원 내부 및 외부교육', path: '/' },
    ...over,
  };
}

function renderRow(record: PerformanceRecord) {
  return render(
    <table><tbody><RecordRow record={record} onDelete={vi.fn()} /></tbody></table>,
  );
}

describe('RecordRow — 유료/무료 칸', () => {
  it('직원 실적은 빈 값이 아니라 "해당 없음"으로 적는다', () => {
    // 직원 교육·회의에는 이용료 개념이 없다. '-'로 두면 빠뜨린 칸처럼 읽힌다.
    renderRow(makeRecord({
      recordType: 'STAFF' as RecordType,
      participantUserId: 'u9',
      participant: { id: 'u9', name: '권민지' },
    }));
    expect(screen.getByText('해당 없음')).toBeInTheDocument();
  });

  it('인원·건수 실적은 이 칸을 쓰지 않는다 — 무료/유료 인원수를 따로 적는다', () => {
    renderRow(makeRecord({ recordType: 'AGGREGATE' as RecordType, freeMaleCount: 3 }));
    expect(screen.getByText('무료 3 · 유료 0')).toBeInTheDocument();
    expect(screen.queryByText('해당 없음')).not.toBeInTheDocument();
  });

  it('개별 실적에서 비어 있는 건 고르지 않은 것이므로 그대로 "-"', () => {
    renderRow(makeRecord({
      clientId: 'c1',
      client: { id: 'c1', clientNumber: '1', name: '홍길동' },
    }));
    expect(screen.queryByText('해당 없음')).not.toBeInTheDocument();
  });

  it('값이 있으면 유형과 무관하게 그 값을 쓴다', () => {
    renderRow(makeRecord({
      isPaid: true,
      clientId: 'c1',
      client: { id: 'c1', clientNumber: '1', name: '홍길동' },
    }));
    expect(screen.getByText('유료')).toBeInTheDocument();
  });
});

describe('SortableHeaderCell — 정렬 머리글', () => {
  function renderHeader(sort: { key: 'name' | 'date'; dir: 'asc' | 'desc' }, onSort = vi.fn()) {
    render(
      <table>
        <thead>
          <tr>
            <SortableHeaderCell label="이름" sortKey="name" sort={sort} onSort={onSort} />
            <SortableHeaderCell label="날짜" sortKey="date" sort={sort} onSort={onSort} />
          </tr>
        </thead>
      </table>,
    );
    return onSort;
  }

  it('정렬 중인 열만 aria-sort로 방향을 알린다', () => {
    renderHeader({ key: 'date', dir: 'desc' });
    const [name, date] = screen.getAllByRole('columnheader');
    expect(date).toHaveAttribute('aria-sort', 'descending');
    expect(name).not.toHaveAttribute('aria-sort');
  });

  it('오름차순이면 ascending', () => {
    renderHeader({ key: 'name', dir: 'asc' });
    expect(screen.getAllByRole('columnheader')[0]).toHaveAttribute('aria-sort', 'ascending');
  });

  it('정렬 중인 열에는 방향 표시(▲/▼)가 보인다', () => {
    renderHeader({ key: 'name', dir: 'asc' });
    expect(screen.getByRole('button', { name: /이름/ })).toHaveTextContent('▲');
    renderHeader({ key: 'name', dir: 'desc' });
    expect(screen.getAllByRole('button', { name: /이름/ })[1]).toHaveTextContent('▼');
  });

  it('머리글을 누르면 그 열 키로 onSort를 부른다', () => {
    const onSort = renderHeader({ key: 'date', dir: 'desc' });
    fireEvent.click(screen.getByRole('button', { name: /이름/ }));
    expect(onSort).toHaveBeenCalledWith('name');
  });
});
