import { describe, it, expect } from 'vitest';
import { findBulkRegisterDuplicates } from '../../hooks/utils/clientBulkDuplicates';
import type { BulkPreviewResult, BulkPreviewRow } from '../../lib/api/clients';

function preview(rows: BulkPreviewRow[]): BulkPreviewResult {
  return { totalRows: rows.length, newCount: 0, intraGroupCount: 0, dbMatchCount: 0, rows, intraGroups: [] };
}

function pRow(index: number, extra: Partial<BulkPreviewRow> = {}): BulkPreviewRow {
  return { index, rowNo: index + 1, name: '', birthDate: null, phone: null, ...extra };
}

function dbMatch(name: string, birthDate: string | null, kind: 'id' | 'exact' | 'similar' = 'similar') {
  return {
    kind,
    reason: '이름·생년월일 일치 (연락처 다름)',
    clientId: 'c1',
    clientNumber: 'C-0001',
    name,
    status: 'active',
    birthDate,
    phone: null,
  };
}

// 현장 제보(2026-10): 신규 등록은 이름+생년월일이 겹치면 경고하는데,
// 붙여넣기 일괄 등록은 중복 확인 없이 그대로 저장됐다.
describe('findBulkRegisterDuplicates', () => {
  it('이미 등록된 이용자와 이름·생년월일이 같은 행을 찾는다', () => {
    const rows = [
      { name: '홍길동', birthDate: '1950-01-01', rowNo: 1 },
      { name: '김철수', birthDate: '1960-02-02', rowNo: 2 },
    ];
    const result = findBulkRegisterDuplicates(
      rows,
      preview([pRow(0, { dbMatch: dbMatch('홍길동', '1950-01-01') }), pRow(1)]),
    );

    expect([...result.keys()]).toEqual([0]);
    expect(result.get(0)).toContain('C-0001');
  });

  it('이름·연락처만 같고 생년월일이 다른 매칭은 중복으로 보지 않는다 — 신규 등록과 같은 기준', () => {
    const rows = [{ name: '홍길동', birthDate: '1950-01-01', rowNo: 1 }];
    const result = findBulkRegisterDuplicates(
      rows,
      preview([pRow(0, { dbMatch: dbMatch('홍길동', '1977-07-07') })]),
    );

    expect(result.size).toBe(0);
  });

  it('표 안에서 이름·생년월일이 같은 행은 두 번째부터 중복이다', () => {
    const rows = [
      { name: '홍길동', birthDate: '1950-01-01', rowNo: 1 },
      { name: '홍 길동', birthDate: '1950-01-01', rowNo: 4 }, // 띄어쓰기만 다르다
      { name: '홍길동', birthDate: '1951-01-01', rowNo: 5 }, // 생년월일이 다르면 다른 사람
    ];
    const result = findBulkRegisterDuplicates(rows, preview([pRow(0), pRow(1), pRow(2)]));

    expect([...result.keys()]).toEqual([1]);
    expect(result.get(1)).toContain('1행');
  });

  it('겹치는 것이 없으면 빈 결과', () => {
    const rows = [{ name: '홍길동', birthDate: '1950-01-01', rowNo: 1 }];
    expect(findBulkRegisterDuplicates(rows, preview([pRow(0)])).size).toBe(0);
  });
});
