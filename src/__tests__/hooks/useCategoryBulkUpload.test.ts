import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import * as XLSX from 'xlsx';
import {
  parseIntCell,
  useCategoryBulkUpload,
} from '../../hooks/useCategoryBulkUpload';
import * as catApi from '../../lib/api/categories';
import type { BulkCategoryResult } from '../../lib/api/categories';
import toast from 'react-hot-toast';

// xlsx는 훅이 동적 import한다 → 모듈 전체를 목으로 대체.
vi.mock('xlsx', () => ({
  read: vi.fn(),
  utils: { sheet_to_json: vi.fn() },
}));

vi.mock('../../lib/api/categories', () => ({
  bulkCreateCategories: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
}));

const LEVELS = ['대분류', '중분류', '소분류'];

function makeFile(): File {
  return { name: 'c.xlsx', arrayBuffer: async () => new ArrayBuffer(0) } as unknown as File;
}

function result(overrides: Partial<BulkCategoryResult> = {}): BulkCategoryResult {
  return {
    totalRows: 1,
    successCount: 1,
    skippedCount: 0,
    updatedCount: 0,
    failedCount: 0,
    pathNodesCreated: 0,
    success: [{ row: 1, id: 'id1', name: '한글교실', path: 'a>b', action: 'create' }],
    failed: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(XLSX.read).mockReturnValue({ SheetNames: ['S'], Sheets: { S: {} } } as never);
});

describe('parseIntCell', () => {
  it('빈 값·null·undefined는 undefined', () => {
    expect(parseIntCell('')).toBeUndefined();
    expect(parseIntCell(null)).toBeUndefined();
    expect(parseIntCell(undefined)).toBeUndefined();
  });
  it('공백만 있으면 undefined', () => {
    expect(parseIntCell('   ')).toBeUndefined();
  });
  it('콤마를 제거하고 정수로', () => {
    expect(parseIntCell('1,234')).toBe(1234);
    expect(parseIntCell('12')).toBe(12);
  });
  it('숫자 셀(number)도 파싱', () => {
    expect(parseIntCell(42)).toBe(42);
  });
  it('숫자 외 문자가 섞이면 undefined', () => {
    expect(parseIntCell('12개')).toBeUndefined();
    expect(parseIntCell('abc')).toBeUndefined();
    expect(parseIntCell('3.5')).toBeUndefined();
    expect(parseIntCell('-5')).toBeUndefined();
  });
});

describe('useCategoryBulkUpload — 초기 상태', () => {
  it('기본 상태값', () => {
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );
    expect(r.current.showBulkUpload).toBe(false);
    expect(r.current.bulkUploading).toBe(false);
    expect(r.current.bulkResult).toBeNull();
    expect(r.current.overwriteExisting).toBe(false);
  });

  it('resetBulkUpload가 상태를 초기화', () => {
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );
    act(() => r.current.setOverwriteExisting(true));
    expect(r.current.overwriteExisting).toBe(true);
    act(() => r.current.resetBulkUpload());
    expect(r.current.overwriteExisting).toBe(false);
    expect(r.current.bulkResult).toBeNull();
  });
});

describe('handleBulkUploadFile — 행 빌드 & payload', () => {
  it('레벨 라벨·유료/상태·목표를 파싱해 create 모드로 전송', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      {
        대분류: ' 노인복지 ',
        중분류: '한글교실',
        소분류: '',
        '무료/유료': '유료',
        상태: '활성',
        '목표 회수': '12',
        '목표 실인원': '1,000',
        '목표 연인원': '',
      },
    ] as never);
    vi.mocked(catApi.bulkCreateCategories).mockResolvedValue(result());
    const onSuccess = vi.fn();
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess }),
    );

    await act(async () => {
      await r.current.handleBulkUploadFile(makeFile());
    });

    expect(catApi.bulkCreateCategories).toHaveBeenCalledTimes(1);
    const [rows, year, mode] = vi.mocked(catApi.bulkCreateCategories).mock.calls[0];
    expect(year).toBe(2026);
    expect(mode).toBe('create');
    expect(rows).toHaveLength(1);
    // 후행 빈 소분류는 pop, 대분류는 trim
    expect(rows[0].names).toEqual(['노인복지', '한글교실']);
    expect(rows[0].isPaid).toBe(true);
    expect(rows[0].isActive).toBe(true);
    expect(rows[0].targetCount).toBe(12);
    expect(rows[0].targetUniquePeople).toBe(1000);
    // 빈 목표 연인원은 설정 안 함
    expect(rows[0].targetTotalPeople).toBeUndefined();
    expect(toast.success).toHaveBeenCalledWith('1건 신규');
    expect(onSuccess).toHaveBeenCalled();
    expect(r.current.bulkResult).not.toBeNull();
  });

  it('무료·비활성 및 overwriteExisting=true → upsert 모드', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 대분류: '사업A', '무료/유료': '무료', 상태: '비활성' },
    ] as never);
    vi.mocked(catApi.bulkCreateCategories).mockResolvedValue(
      result({ updatedCount: 1, success: [], successCount: 0 }),
    );
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2025, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );
    act(() => r.current.setOverwriteExisting(true));

    await act(async () => {
      await r.current.handleBulkUploadFile(makeFile());
    });

    const [rows, year, mode] = vi.mocked(catApi.bulkCreateCategories).mock.calls[0];
    expect(year).toBe(2025);
    expect(mode).toBe('upsert');
    expect(rows[0].names).toEqual(['사업A']);
    expect(rows[0].isPaid).toBe(false);
    expect(rows[0].isActive).toBe(false);
    expect(toast.success).toHaveBeenCalledWith('1건 수정');
  });

  it('첫 열이 비면 행을 건너뛰고, 유효 행이 없으면 error 토스트·API 미호출', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 대분류: '', 중분류: '고아', 상태: '활성' },
    ] as never);
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );

    await act(async () => {
      await r.current.handleBulkUploadFile(makeFile());
    });

    expect(catApi.bulkCreateCategories).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('"대분류" 열을 확인해주세요.'),
    );
  });

  it('처리된 사업이 하나도 없으면 error 토스트', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([{ 대분류: '사업B' }] as never);
    vi.mocked(catApi.bulkCreateCategories).mockResolvedValue(
      result({ success: [], successCount: 0, failedCount: 1 }),
    );
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );

    await act(async () => {
      await r.current.handleBulkUploadFile(makeFile());
    });

    expect(toast.error).toHaveBeenCalledWith('등록되거나 수정된 사업이 없습니다.');
  });

  it('시트가 없으면 catch에서 error 토스트', async () => {
    vi.mocked(XLSX.read).mockReturnValue({ SheetNames: [], Sheets: {} } as never);
    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );

    await act(async () => {
      await r.current.handleBulkUploadFile(makeFile());
    });

    expect(toast.error).toHaveBeenCalledWith('시트를 찾을 수 없습니다.');
    expect(r.current.bulkUploading).toBe(false);
  });
});

describe('handleBulkUploadFile — 담당 지정', () => {
  it('resolveRowAssign이 준 담당팀·담당자를 행에 실어 보낸다', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 대분류: '교육사업팀', 중분류: '한글교실', 소분류: '' },
      { 대분류: '없는팀', 중분류: '요가교실', 소분류: '' },
    ] as never);
    vi.mocked(catApi.bulkCreateCategories).mockResolvedValue(result());

    // 1단계 이름이 '교육사업팀'인 행만 자동 매칭된 상황을 흉내낸다.
    const resolveRowAssign = (name: string) =>
      name === '교육사업팀'
        ? { assignedTeamIds: ['t1'], assignedUserIds: ['u1'], autoMatched: true }
        : { assignedUserIds: ['u1'], autoMatched: false };

    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn(), resolveRowAssign }),
    );

    await act(async () => { await r.current.handleBulkUploadFile(makeFile()); });

    const rows = vi.mocked(catApi.bulkCreateCategories).mock.calls[0]?.[0] as Array<{
      names: string[];
      assignedTeamIds?: string[];
      assignedUserIds?: string[];
    }>;
    expect(rows[0]?.assignedTeamIds).toEqual(['t1']);
    expect(rows[0]?.assignedUserIds).toEqual(['u1']);
    expect(rows[1]?.assignedTeamIds).toBeUndefined();
    expect(rows[1]?.assignedUserIds).toEqual(['u1']);

    // 자동 지정된 건수를 결과 안내에 알려준다.
    expect(vi.mocked(toast.success).mock.calls.some(([msg]) => String(msg).includes('담당팀 자동 지정 1건'))).toBe(true);
  });

  it('resolveRowAssign이 없으면 담당을 건드리지 않는다', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 대분류: '교육사업팀', 중분류: '한글교실', 소분류: '' },
    ] as never);
    vi.mocked(catApi.bulkCreateCategories).mockResolvedValue(result());

    const { result: r } = renderHook(() =>
      useCategoryBulkUpload({ year: 2026, levelLabels: LEVELS, onSuccess: vi.fn() }),
    );

    await act(async () => { await r.current.handleBulkUploadFile(makeFile()); });

    const rows = vi.mocked(catApi.bulkCreateCategories).mock.calls[0]?.[0] as unknown as Array<
      Record<string, unknown>
    >;
    expect(rows[0]).not.toHaveProperty('assignedTeamIds');
    expect(rows[0]).not.toHaveProperty('assignedUserIds');
  });
});
