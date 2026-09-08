import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { useClientBulkUpload } from '../../hooks/useClientBulkUpload';
import * as clientsApi from '../../lib/api/clients';
import type {
  BulkPreviewResult,
  BulkPreviewDbMatch,
  BulkCreateResult,
} from '../../lib/api/clients';
import type { ClientExtraFieldDef } from '../../types/client';

// xlsx는 훅이 동적 import한다 → 모듈 전체를 목으로 대체.
vi.mock('xlsx', () => ({
  read: vi.fn(),
  utils: { sheet_to_json: vi.fn() },
}));

vi.mock('../../lib/api/clients', () => ({
  previewBulkClients: vi.fn(),
  bulkCreateClients: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const ID_HEADER = '고유번호(수정금지)';

function makeFile(): File {
  return {
    name: 'clients.xlsx',
    size: 10,
    type: 'application/vnd.ms-excel',
    arrayBuffer: async () => new ArrayBuffer(0),
  } as unknown as File;
}

/** sheet_to_json이 raw:false/raw:true 두 번 호출되므로 동일 배열을 반환하게 세팅. */
function setSheetRows(rows: Array<Record<string, unknown>>) {
  vi.mocked(XLSX.utils.sheet_to_json).mockReturnValue(rows as never);
}

function dbMatch(kind: BulkPreviewDbMatch['kind'], clientId: string): BulkPreviewDbMatch {
  return {
    kind,
    reason: `${kind} 매칭`,
    clientId,
    clientNumber: 'C-100',
    name: '기존',
    status: 'active',
    birthDate: null,
    phone: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(XLSX.read).mockReturnValue({ SheetNames: ['S'], Sheets: { S: {} } } as never);
});

describe('useClientBulkUpload — 초기 상태', () => {
  it('업로드 단계에서 시작하고 상태가 비어있다', () => {
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    expect(result.current.bulkStep).toBe('upload');
    expect(result.current.bulkRows).toHaveLength(0);
    expect(result.current.bulkPreview).toBeNull();
    expect(result.current.bulkResult).toBeNull();
    expect(result.current.dbDecisions).toEqual({});
    expect(result.current.groupDecisions).toEqual({});
  });
});

describe('useClientBulkUpload — handleBulkUpload', () => {
  it('엑셀 행을 파싱해 rows로 만들고 preview 응답으로 dbDecisions를 초기화한다', async () => {
    setSheetRows([
      { 이름: '홍길동', [ID_HEADER]: 'excel-id-1', 연락처: '01012345678', 성별: '남', 생년월일: '1950-03-15' }, // id 매칭
      { 이름: '김철수', 성별: '여', 생년월일: '1960-01-02' }, // exact 매칭
      { 이름: '이영희', 생년월일: '1971-11-11' }, // 신규
    ]);
    const preview: BulkPreviewResult = {
      totalRows: 3,
      newCount: 1,
      intraGroupCount: 0,
      dbMatchCount: 2,
      rows: [
        { index: 0, rowNo: 2, name: '홍길동', birthDate: '1950-03-15', phone: '010-1234-5678', dbMatch: dbMatch('id', 'db-1') },
        { index: 1, rowNo: 3, name: '김철수', birthDate: null, phone: null, dbMatch: dbMatch('exact', 'db-2') },
        { index: 2, rowNo: 4, name: '이영희', birthDate: null, phone: null },
      ],
      intraGroups: [],
    };
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue(preview);

    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    // 이름 없는 행은 제외 — 3행 모두 이름 있음
    expect(result.current.bulkRows).toHaveLength(3);
    const first = result.current.bulkRows[0]!;
    expect(first.name).toBe('홍길동');
    expect(first.clientId).toBe('excel-id-1');
    expect(first.gender).toBe('male'); // parseGender REAL
    expect(first.phone).toBe('010-1234-5678'); // formatPhoneNumber REAL
    expect(first.birthDate).toBe('1950-03-15'); // parseBirthDate REAL

    // id 매칭 → updateExisting, exact 매칭 → skip, 신규 → 항목 없음
    expect(result.current.dbDecisions).toEqual({ 0: 'updateExisting', 1: 'skip' });
    expect(result.current.groupDecisions).toEqual({});
    expect(result.current.bulkPreview).toEqual(preview);
    expect(result.current.bulkStep).toBe('preview');
  });

  it('이름이 없는 행은 건너뛴다', async () => {
    setSheetRows([
      { 이름: '   ' }, // 공백만 → 제외
      { 이름: '유효행', 생년월일: '1980-02-03' },
    ]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 1, newCount: 1, intraGroupCount: 0, dbMatchCount: 0, rows: [
        { index: 0, rowNo: 2, name: '유효행', birthDate: null, phone: null },
      ], intraGroups: [],
    });
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });
    expect(result.current.bulkRows).toHaveLength(1);
    expect(result.current.bulkRows[0]!.name).toBe('유효행');
  });

  it('extraFields 라벨 열을 key로 매핑하고 숫자 타입을 변환한다', async () => {
    const extraFields: ClientExtraFieldDef[] = [
      { key: 'grade', label: '등급', type: 'text' },
      { key: 'age', label: '나이', type: 'number' },
      { key: 'skip', label: '없는열', type: 'text' },
    ] as unknown as ClientExtraFieldDef[];
    setSheetRows([{ 이름: '박민수', 생년월일: '1961-05-06', 등급: 'A', 나이: '65' }]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 1, newCount: 1, intraGroupCount: 0, dbMatchCount: 0, rows: [
        { index: 0, rowNo: 2, name: '박민수', birthDate: null, phone: null },
      ], intraGroups: [],
    });
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn(), extraFields }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });
    expect(result.current.bulkRows[0]!.extraValues).toEqual({ grade: 'A', age: 65 });
  });

  it('유효한 행이 없으면 toast.error를 띄우고 preview 요청을 하지 않는다', async () => {
    setSheetRows([{ 이름: '' }]);
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });
    expect(clientsApi.previewBulkClients).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
    expect(result.current.bulkStep).toBe('upload');
  });

  it('서버 상한을 넘는 행은 제외하고 나머지만 전송한다', async () => {
    setSheetRows([
      { 이름: '홍길동', 생년월일: '1950-03-15' },
      { 이름: '김철수', 생년월일: '1960-01-02', 메모: '메'.repeat(501) }, // 메모 500자 초과 → 제외
      { 이름: '이영희', 생년월일: '1971-11-11' },
    ]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 2, newCount: 2, intraGroupCount: 0, dbMatchCount: 0, rows: [
        { index: 0, rowNo: 2, name: '홍길동', birthDate: null, phone: null },
        { index: 1, rowNo: 3, name: '이영희', birthDate: null, phone: null },
      ], intraGroups: [],
    });

    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    const sent = vi.mocked(clientsApi.previewBulkClients).mock.calls[0]![0];
    expect(sent.map((r) => r.name)).toEqual(['홍길동', '이영희']);
    expect(result.current.bulkRows).toHaveLength(2);
    expect(result.current.bulkStep).toBe('preview');

    // 제외 사유는 엑셀 행 번호(헤더 1행 기준)와 함께 남는다 — 2번째 데이터 행 = 3행
    expect(result.current.bulkIssues).toEqual([
      { excelRow: 3, name: '김철수', reason: expect.stringContaining('메모'), kind: 'excluded' },
    ]);
  });

  it('모든 행이 상한을 넘으면 preview를 호출하지 않고 사유를 알려준다', async () => {
    setSheetRows([{ 이름: '가'.repeat(51), 생년월일: '1950-03-15' }]);
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    expect(clientsApi.previewBulkClients).not.toHaveBeenCalled();
    expect(result.current.bulkStep).toBe('upload');
    expect(result.current.bulkIssues).toHaveLength(1);
    expect(vi.mocked(toast.error).mock.calls.flat().join(' ')).toContain('이름');
  });

  // 이름만 있는 행은 서버 중복 판정에서 아예 빠져(api/src/lib/clientMatch.ts) 미리보기에
  // 경고 없이 "신규"로 떴다 — 화면 등록에서 막은 구멍이 파일 업로드에 남아 있었다.
  it('생년월일이 빈 신규 행은 제외하고 사유를 남긴다', async () => {
    setSheetRows([
      { 이름: '홍길동', 생년월일: '1950-03-15' },
      { 이름: '김철수' }, // 생년월일 없음 → 제외
    ]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 1, newCount: 1, intraGroupCount: 0, dbMatchCount: 0, rows: [
        { index: 0, rowNo: 2, name: '홍길동', birthDate: '1950-03-15', phone: null },
      ], intraGroups: [],
    });

    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    const sent = vi.mocked(clientsApi.previewBulkClients).mock.calls[0]![0];
    expect(sent.map((r) => r.name)).toEqual(['홍길동']);
    expect(result.current.bulkIssues).toEqual([
      { excelRow: 3, name: '김철수', reason: '생년월일이 없습니다 (신규 등록에는 필수)', kind: 'excluded' },
    ]);
  });

  it('생년월일을 날짜로 읽을 수 없는 신규 행은 제외한다 — 사유는 "없다"가 아니라 "읽을 수 없다"', async () => {
    setSheetRows([{ 이름: '홍길동', 생년월일: '미상' }]);

    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    expect(clientsApi.previewBulkClients).not.toHaveBeenCalled();
    expect(result.current.bulkIssues).toEqual([
      {
        excelRow: 2,
        name: '홍길동',
        reason: '생년월일을 날짜로 읽을 수 없습니다 (예: 1950-03-15)',
        kind: 'excluded',
      },
    ]);
  });

  // "현재 데이터 포함" 템플릿으로 기존 이용자를 고치는 흐름. 생년월일 없이 등록된 이용자가
  // 이미 많아서, 그 사람들의 다른 칸을 엑셀로 고치는 길은 열어 둔다(상세 화면 편집과 같은 기준).
  it('고유번호가 있는 행은 생년월일이 비거나 못 읽어도 살린다', async () => {
    setSheetRows([
      { 이름: '홍길동', [ID_HEADER]: 'excel-id-1' }, // 생년월일 없음
      { 이름: '김철수', [ID_HEADER]: 'excel-id-2', 생년월일: '미상' }, // 못 읽음 → 비우고 살림
    ]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 2, newCount: 0, intraGroupCount: 0, dbMatchCount: 2, rows: [
        { index: 0, rowNo: 2, name: '홍길동', birthDate: null, phone: null, dbMatch: dbMatch('id', 'db-1') },
        { index: 1, rowNo: 3, name: '김철수', birthDate: null, phone: null, dbMatch: dbMatch('id', 'db-2') },
      ], intraGroups: [],
    });

    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });

    expect(result.current.bulkRows).toHaveLength(2);
    expect(result.current.bulkRows[0]!.birthDate).toBeNull();
    expect(result.current.bulkIssues).toEqual([
      { excelRow: 3, name: '김철수', reason: expect.stringContaining('비워둡니다'), kind: 'cleared' },
    ]);
  });

  it('preview 실패 시 toast.error로 처리한다', async () => {
    setSheetRows([{ 이름: '홍길동', 생년월일: '1950-03-15' }]);
    vi.mocked(clientsApi.previewBulkClients).mockRejectedValue(new Error('서버 오류'));
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });
    expect(toast.error).toHaveBeenCalledWith('서버 오류');
    expect(result.current.bulkStep).toBe('upload');
  });
});

describe('useClientBulkUpload — handleBulkConfirm (DB 결정 병합)', () => {
  async function uploadThreeRows(onSuccess = vi.fn()) {
    setSheetRows([
      { 이름: '홍길동', 생년월일: '1950-03-15' },
      { 이름: '김철수', 생년월일: '1960-01-02' },
      { 이름: '이영희', 생년월일: '1971-11-11' },
    ]);
    const preview: BulkPreviewResult = {
      totalRows: 3, newCount: 1, intraGroupCount: 0, dbMatchCount: 2,
      rows: [
        { index: 0, rowNo: 2, name: '홍길동', birthDate: null, phone: null, dbMatch: dbMatch('id', 'db-1') },
        { index: 1, rowNo: 3, name: '김철수', birthDate: null, phone: null, dbMatch: dbMatch('exact', 'db-2') },
        { index: 2, rowNo: 4, name: '이영희', birthDate: null, phone: null },
      ],
      intraGroups: [],
    };
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue(preview);
    const hook = renderHook(() => useClientBulkUpload({ onSuccess }));
    await act(async () => { await hook.result.current.handleBulkUpload(makeFile()); });
    return hook;
  }

  it('기본 결정으로 updateExisting/skip/create 액션을 담아 전송한다', async () => {
    const onSuccess = vi.fn();
    const result: BulkCreateResult = {
      successCount: 2, failedCount: 0, skippedCount: 1,
      success: [
        { row: 2, id: 'db-1', clientNumber: 'C-1', name: '홍길동', action: 'updateExisting' },
        { row: 4, id: 'new-3', clientNumber: 'C-3', name: '이영희', action: 'create' },
      ],
      failed: [],
    };
    vi.mocked(clientsApi.bulkCreateClients).mockResolvedValue(result);

    const hook = await uploadThreeRows(onSuccess);
    await act(async () => { await hook.result.current.handleBulkConfirm(); });

    expect(clientsApi.bulkCreateClients).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(clientsApi.bulkCreateClients).mock.calls[0]![0];
    expect(sent).toHaveLength(3);
    expect(sent[0]).toMatchObject({ name: '홍길동', action: 'updateExisting', existingClientId: 'db-1' });
    expect(sent[1]).toMatchObject({ name: '김철수', action: 'skip' });
    expect(sent[1]).not.toHaveProperty('existingClientId');
    expect(sent[2]).toMatchObject({ name: '이영희', action: 'create' });

    expect(hook.result.current.bulkResult).toEqual(result);
    expect(hook.result.current.bulkStep).toBe('result');
    expect(toast.success).toHaveBeenCalled();
    expect(onSuccess).toHaveBeenCalledTimes(1);
  });

  it('사용자가 dbDecisions를 바꾸면(skip→create, updateExisting→skip) 그대로 반영된다', async () => {
    vi.mocked(clientsApi.bulkCreateClients).mockResolvedValue({
      successCount: 1, failedCount: 0, skippedCount: 1,
      success: [{ row: 3, id: 'new-2', clientNumber: 'C-2', name: '김철수', action: 'create' }],
      failed: [],
    });
    const hook = await uploadThreeRows();
    act(() => {
      hook.result.current.setDbDecisions({ 0: 'skip', 1: 'create' });
    });
    await act(async () => { await hook.result.current.handleBulkConfirm(); });

    const sent = vi.mocked(clientsApi.bulkCreateClients).mock.calls[0]![0];
    expect(sent[0]).toMatchObject({ name: '홍길동', action: 'skip' });
    // dbMatch가 있어도 'create' 결정이면 create (existingClientId 없음)
    expect(sent[1]).toMatchObject({ name: '김철수', action: 'create' });
    expect(sent[1]).not.toHaveProperty('existingClientId');
    expect(sent[2]).toMatchObject({ name: '이영희', action: 'create' });
  });

  it('bulkPreview가 없으면 아무 것도 하지 않는다', async () => {
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkConfirm(); });
    expect(clientsApi.bulkCreateClients).not.toHaveBeenCalled();
  });

  it('등록/건너뜀이 모두 0이면 실패 toast만 띄운다', async () => {
    vi.mocked(clientsApi.bulkCreateClients).mockResolvedValue({
      successCount: 0, failedCount: 0, skippedCount: 0, success: [], failed: [],
    });
    const onSuccess = vi.fn();
    const hook = await uploadThreeRows(onSuccess);
    await act(async () => { await hook.result.current.handleBulkConfirm(); });
    expect(toast.error).toHaveBeenCalledWith('등록된 이용자가 없습니다.');
    expect(onSuccess).not.toHaveBeenCalled();
  });
});

describe('useClientBulkUpload — handleBulkConfirm (그룹 결정 병합)', () => {
  async function uploadGroup(groupAction?: 'pickOne' | 'merge' | 'separate') {
    setSheetRows([
      { 이름: '박민수', 생년월일: '1961-05-06' },              // idx 0 (대표, 연락처 없음)
      { 이름: '박민수', 생년월일: '1961-05-06', 연락처: '01099998888' }, // idx 1 (연락처 있음)
      { 이름: '단독행', 생년월일: '1972-07-08' },              // idx 2
    ]);
    const preview: BulkPreviewResult = {
      totalRows: 3, newCount: 3, intraGroupCount: 1, dbMatchCount: 0,
      rows: [
        { index: 0, rowNo: 2, name: '박민수', birthDate: null, phone: null, intraDuplicateGroupId: 1 },
        { index: 1, rowNo: 3, name: '박민수', birthDate: null, phone: '010-9999-8888', intraDuplicateGroupId: 1 },
        { index: 2, rowNo: 4, name: '단독행', birthDate: null, phone: null },
      ],
      intraGroups: [{ groupId: 1, rowIndexes: [0, 1] }],
    };
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue(preview);
    vi.mocked(clientsApi.bulkCreateClients).mockResolvedValue({
      successCount: 1, failedCount: 0, skippedCount: 0,
      success: [{ row: 2, id: 'n1', clientNumber: 'C', name: '박민수', action: 'create' }],
      failed: [],
    });
    const hook = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await hook.result.current.handleBulkUpload(makeFile()); });
    if (groupAction) {
      act(() => { hook.result.current.setGroupDecisions({ 1: { action: groupAction, representativeIndex: 0 } }); });
    }
    return hook;
  }

  it('기본(pickOne)은 그룹 대표 1행만 남긴다', async () => {
    const hook = await uploadGroup();
    // 초기 groupDecisions가 pickOne으로 세팅되었는지 확인
    expect(hook.result.current.groupDecisions).toEqual({ 1: { action: 'pickOne', representativeIndex: 0 } });
    await act(async () => { await hook.result.current.handleBulkConfirm(); });
    const sent = vi.mocked(clientsApi.bulkCreateClients).mock.calls[0]![0];
    expect(sent).toHaveLength(2); // 대표행 + 단독행
    expect(sent[0]).toMatchObject({ name: '박민수', action: 'create' });
    expect(sent[0].phone).toBeNull(); // 대표(idx0) — 병합 없음
    expect(sent[1]).toMatchObject({ name: '단독행' });
  });

  it('merge는 대표 행의 빈 필드를 다른 멤버 값으로 채운다', async () => {
    const hook = await uploadGroup('merge');
    await act(async () => { await hook.result.current.handleBulkConfirm(); });
    const sent = vi.mocked(clientsApi.bulkCreateClients).mock.calls[0]![0];
    expect(sent).toHaveLength(2);
    // 대표(idx0) phone은 비어있었고 idx1의 값으로 병합됨 (mergeRowsForGroup REAL)
    expect(sent[0]).toMatchObject({ name: '박민수', phone: '010-9999-8888', action: 'create' });
  });

  it('separate는 그룹 멤버를 각각 별도 행으로 남긴다', async () => {
    const hook = await uploadGroup('separate');
    await act(async () => { await hook.result.current.handleBulkConfirm(); });
    const sent = vi.mocked(clientsApi.bulkCreateClients).mock.calls[0]![0];
    expect(sent).toHaveLength(3); // 두 멤버 + 단독행
    expect(sent.filter((r) => r.name === '박민수')).toHaveLength(2);
  });
});

describe('useClientBulkUpload — resetBulk', () => {
  it('모든 상태를 초기값으로 되돌린다', async () => {
    setSheetRows([{ 이름: '홍길동', 생년월일: '1950-03-15' }]);
    vi.mocked(clientsApi.previewBulkClients).mockResolvedValue({
      totalRows: 1, newCount: 1, intraGroupCount: 0, dbMatchCount: 0,
      rows: [{ index: 0, rowNo: 2, name: '홍길동', birthDate: null, phone: null }], intraGroups: [],
    });
    const { result } = renderHook(() => useClientBulkUpload({ onSuccess: vi.fn() }));
    await act(async () => { await result.current.handleBulkUpload(makeFile()); });
    expect(result.current.bulkStep).toBe('preview');
    act(() => { result.current.resetBulk(); });
    expect(result.current.bulkStep).toBe('upload');
    expect(result.current.bulkRows).toHaveLength(0);
    expect(result.current.bulkPreview).toBeNull();
    expect(result.current.dbDecisions).toEqual({});
    expect(result.current.groupDecisions).toEqual({});
  });
});
