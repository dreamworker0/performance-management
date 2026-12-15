import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { ChangeEvent } from 'react';
import * as XLSX from 'xlsx';
import { useRecordBulkUpload } from '../../hooks/useRecordBulkUpload';
import * as perfApi from '../../lib/api/performance';
import type { CategoryNode } from '../../types/category';

// xlsx는 훅이 동적 import한다 → 모듈 전체를 목으로 대체.
vi.mock('xlsx', () => ({
  read: vi.fn(),
  utils: {
    sheet_to_json: vi.fn(),
    aoa_to_sheet: vi.fn(),
    book_new: vi.fn(),
    book_append_sheet: vi.fn(),
  },
  writeFile: vi.fn(),
}));

vi.mock('../../lib/api/performance', () => ({
  BULK_ROW_CHUNK_SIZE: 400,
  createBulkIndividual: vi.fn(),
  createBulkAggregate: vi.fn(),
  createBulkPartner: vi.fn(),
  // 동명이인 후보 — 이 파일은 후보 없음(묻지 않음)으로 둔다. 확인 흐름은 recordBulkNameConfirm·모달 테스트가 본다.
  fetchBulkNameCandidates: vi.fn(async () => []),
}));

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const categories = [
  { id: 'c1', name: '한글교실', isLeaf: true, isActive: true },
  { id: 'c2', name: '비활성사업', isLeaf: true, isActive: false },
] as unknown as CategoryNode[];

function fileEvent(): ChangeEvent<HTMLInputElement> {
  return {
    target: {
      files: [{ name: 'x.xlsx', arrayBuffer: async () => new ArrayBuffer(0) }],
      value: '',
    },
  } as unknown as ChangeEvent<HTMLInputElement>;
}

beforeEach(() => {
  vi.clearAllMocks();
  // 어떤 시트든 하나 있는 워크북으로 취급.
  vi.mocked(XLSX.read).mockReturnValue({ SheetNames: ['S'], Sheets: { S: {} } } as never);
});

describe('useRecordBulkUpload', () => {
  it('초기 상태는 INDIVIDUAL, 빈 rows', () => {
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    expect(result.current.uploadType).toBe('INDIVIDUAL');
    expect(result.current.rows).toHaveLength(0);
    // 비활성 leaf는 제외
    expect(result.current.leaves.map((c) => c.id)).toEqual(['c1']);
  });

  it('switchType으로 유형 전환', () => {
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    act(() => result.current.switchType('AGGREGATE'));
    expect(result.current.uploadType).toBe('AGGREGATE');
  });

  it('handleFile: 유효/오류 행을 파싱해 rows·errorCount·validCount 세팅', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동' }, // 유효
      { 세부사업명: '없는사업', 날짜: '2026-07-02', 이름: '김철수' }, // 오류(미매칭)
    ] as never);
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    expect(result.current.rows).toHaveLength(2);
    expect(result.current.errorCount).toBe(1);
    expect(result.current.validCount).toBe(1);
    expect(result.current.fileName).toBe('x.xlsx');
  });

  it('handleFile: 엑셀 날짜 셀은 표시 문자열이 아니라 raw 값으로 읽는다', async () => {
    // 엑셀 기본 날짜 서식은 raw:false에서 "1/2/26"으로 찍힌다 → 그대로 믿으면 2001-02-26.
    vi.mocked(XLSX.utils.sheet_to_json).mockImplementation(
      (_ws: unknown, opts?: { raw?: boolean }) =>
        (opts?.raw
          ? [{ 세부사업명: '한글교실', 날짜: new Date(2026, 0, 2), 이름: '홍길동' }]
          : [{ 세부사업명: '한글교실', 날짜: '1/2/26', 이름: '홍길동' }]) as never,
    );
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    expect(result.current.rows[0]?.date).toBe('2026-01-02');
    expect(result.current.errorCount).toBe(0);
  });

  it('submit: 유형별 올바른 API 호출 + onCompleted/onClose', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동' },
    ] as never);
    vi.mocked(perfApi.createBulkIndividual).mockResolvedValue({ added: 1 } as never);
    const onClose = vi.fn();
    const onCompleted = vi.fn();
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose, onCompleted }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    expect(result.current.errorCount).toBe(0);
    await act(async () => { await result.current.submit(); });
    expect(perfApi.createBulkIndividual).toHaveBeenCalledTimes(1);
    expect(perfApi.createBulkAggregate).not.toHaveBeenCalled();
    expect(onCompleted).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalled();
  });

  it('submit: 서버가 여러 행을 거절하면 해당 행을 모두 오류로 표시한다', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동' },
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '이유진' },
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '박서준' },
    ] as never);
    vi.mocked(perfApi.createBulkIndividual).mockRejectedValue(
      Object.assign(new Error('2행: 이용자 "이유진"를 찾을 수 없습니다.'), {
        rowErrors: [
          { index: 1, message: '2행: 이용자 "이유진"를 찾을 수 없습니다.' },
          { index: 2, message: '3행: 이용자 "박서준"를 찾을 수 없습니다.' },
        ],
      }),
    );
    const onClose = vi.fn();
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    await act(async () => { await result.current.submit(); });

    expect(result.current.errorCount).toBe(2);
    // 서버의 "N행:" 접두어는 떼어낸다 — 미리보기 표는 엑셀 기준 행 번호를 따로 보여준다.
    expect(result.current.rows.map((r) => r.error)).toEqual([
      null,
      '이용자 "이유진"를 찾을 수 없습니다.',
      '이용자 "박서준"를 찾을 수 없습니다.',
    ]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('오류 행이 있으면 submit이 API를 호출하지 않음', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '없는사업', 날짜: '2026-07-02', 이름: '김철수' }, // 오류
    ] as never);
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    expect(result.current.errorCount).toBe(1);
    await act(async () => { await result.current.submit(); });
    expect(perfApi.createBulkIndividual).not.toHaveBeenCalled();
  });
});

describe('useRecordBulkUpload — parseFile (끌어다 놓기 경로)', () => {
  it('File을 그대로 넘겨도 input 선택과 같은 결과를 만든다', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-08-01', 회차: '1', 이름: '홍길동', 유료여부: '무료' },
    ] as never);

    const { result } = renderHook(() =>
      useRecordBulkUpload({ categories, onClose: vi.fn(), onCompleted: vi.fn() }),
    );

    const file = {
      name: '실적.xlsx',
      arrayBuffer: async () => new ArrayBuffer(0),
    } as unknown as File;

    await act(async () => { await result.current.parseFile(file); });

    expect(result.current.fileName).toBe('실적.xlsx');
    expect(result.current.rows).toHaveLength(1);
    expect(result.current.parsing).toBe(false);
  });
});

describe('useRecordBulkUpload — 동명이인 후보 조회 경합', () => {
  const hongCandidates = [{
    name: '홍길동',
    candidates: [
      { clientNumber: 'C-1', name: '홍길동A', birthDate: null, phoneLast4: null, district: null, status: 'active' },
      { clientNumber: 'C-2', name: '홍길동B', birthDate: null, phoneLast4: null, district: null, status: 'active' },
    ],
  }];

  it('조회 중에 초기화하면 늦게 온 결과를 버린다(다른 파일 행에 섞이지 않게)', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동' },
    ] as never);
    let resolveLookup: (v: typeof hongCandidates) => void = () => {};
    vi.mocked(perfApi.fetchBulkNameCandidates).mockImplementationOnce(
      () => new Promise((r) => { resolveLookup = r; }),
    );
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));

    let pending: Promise<void> = Promise.resolve();
    act(() => { pending = result.current.handleFile(fileEvent()); });
    await vi.waitFor(() => expect(perfApi.fetchBulkNameCandidates).toHaveBeenCalled());
    act(() => result.current.reset());
    await act(async () => { resolveLookup(hongCandidates); await pending; });

    expect(result.current.nameSet).toBeNull();
    expect(result.current.checkingNames).toBe(false);
  });

  it('조회가 끝나면 물어볼 이름이 생긴다', async () => {
    vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue([
      { 세부사업명: '한글교실', 날짜: '2026-07-02', 이름: '홍길동' },
    ] as never);
    vi.mocked(perfApi.fetchBulkNameCandidates).mockResolvedValueOnce(hongCandidates);
    const { result } = renderHook(() => useRecordBulkUpload({ categories, onClose: vi.fn() }));
    await act(async () => { await result.current.handleFile(fileEvent()); });
    expect(result.current.nameSet?.questions).toHaveLength(1);
    expect(result.current.nameUnanswered).toBe(1);
  });
});
