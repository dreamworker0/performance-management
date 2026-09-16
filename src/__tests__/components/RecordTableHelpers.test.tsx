import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RecordRow } from '../../components/admin/RecordTableHelpers';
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
