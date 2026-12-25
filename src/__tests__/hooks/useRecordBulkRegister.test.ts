import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import toast from 'react-hot-toast';
import type { CategoryNode } from '../../types/category';

vi.mock('react-hot-toast', () => {
  const fn = Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() });
  return { default: fn };
});

const mockIndividual = vi.fn();
const mockAggregate = vi.fn();
const mockPartner = vi.fn();
vi.mock('../../lib/api/performance', () => ({
  BULK_ROW_CHUNK_SIZE: 400,
  createBulkIndividual: (...a: unknown[]) => mockIndividual(...a),
  createBulkAggregate: (...a: unknown[]) => mockAggregate(...a),
  createBulkPartner: (...a: unknown[]) => mockPartner(...a),
}));

import { useRecordBulkRegister } from '../../hooks/useRecordBulkRegister';

const CATEGORIES = [
  { id: 'cat-1', name: '한글교실', isLeaf: true, isActive: true },
  { id: 'cat-2', name: '컴퓨터교실', isLeaf: true, isActive: false },
  { id: 'cat-3', name: '교육사업', isLeaf: false, isActive: true },
] as unknown as CategoryNode[];

function setup() {
  const onClose = vi.fn();
  const onCompleted = vi.fn();
  const view = renderHook(() => useRecordBulkRegister({ categories: CATEGORIES, onClose, onCompleted }));
  return { ...view, onClose, onCompleted };
}

/** 첫 행에 값을 채운다 */
function fillFirstRow(result: { current: ReturnType<typeof useRecordBulkRegister> }, values: Record<string, string>) {
  const id = result.current.rows[0]!.id;
  act(() => {
    for (const [k, v] of Object.entries(values)) {
      result.current.updateCell(id, k as never, v as never);
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('useRecordBulkRegister', () => {
  it('활성 leaf만 선택 후보로 내놓는다', () => {
    const { result } = setup();
    expect(result.current.leaves.map((c) => c.name)).toEqual(['한글교실']);
  });

  it('세부사업명과 날짜가 모두 찬 행만 저장 후보로 센다', () => {
    const { result } = setup();
    expect(result.current.validCount).toBe(0);

    fillFirstRow(result, { categoryName: '한글교실' });
    expect(result.current.validCount).toBe(0); // 날짜가 없다

    fillFirstRow(result, { date: '2026-03-01' });
    expect(result.current.validCount).toBe(1);
  });

  it('정상 제출하면 개별 실적 엔드포인트로 보내고 완료를 알린다', async () => {
    mockIndividual.mockResolvedValue({ added: 1, skipped: [] });
    const { result, onClose, onCompleted } = setup();

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).toHaveBeenCalledTimes(1);
    const payload = mockIndividual.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(payload).toHaveLength(1);
    expect(payload[0]).toMatchObject({ categoryId: 'cat-1', date: '2026-03-01', clientName: '홍길동' });
    expect(onCompleted).toHaveBeenCalledWith(1);
    expect(onClose).toHaveBeenCalled();
  });

  it('날짜를 20260301처럼 붙여 써도 정규화해서 보낸다', async () => {
    mockIndividual.mockResolvedValue({ added: 1, skipped: [] });
    const { result } = setup();

    fillFirstRow(result, { categoryName: '한글교실', date: '20260301', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    const payload = mockIndividual.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(payload[0]!.date).toBe('2026-03-01');
  });

  it('검증에 걸리면 API를 부르지 않고 첫 오류만 알린다', async () => {
    const { result, onClose } = setup();

    // 이용자번호도 이름도 없다 — 개별 유형의 필수 조건 위반
    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('이용자번호 또는 이름'));
  });

  it('오류 안내는 표의 행 번호(No)로 가리킨다 — 앞에 빈 행이 있어도', async () => {
    // 예전에는 저장 대상만 센 순번이라, 3행에 적은 값이 "1행"으로 안내돼
    // 사용자가 엉뚱한 줄을 들여다봤다.
    const { result } = setup();
    const thirdRowId = result.current.rows[2]!.id;
    act(() => {
      result.current.updateCell(thirdRowId, 'categoryName', '한글교실');
      result.current.updateCell(thirdRowId, 'date', '2026-03-01');
    });

    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('3행:'));
  });

  it('없는 세부사업명을 쓰면 저장하지 않는다', async () => {
    const { result } = setup();

    fillFirstRow(result, { categoryName: '없는교실', date: '2026-03-01', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('찾을 수 없습니다'));
  });

  it('저장할 행이 하나도 없으면 API를 부르지 않는다', async () => {
    const { result } = setup();
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('세부사업명과 날짜'));
  });

  it('API가 실패하면 창을 닫지 않고 사유를 알린다', async () => {
    mockIndividual.mockRejectedValue(new Error('서버가 응답하지 않습니다'));
    const { result, onClose, onCompleted } = setup();

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(onClose).not.toHaveBeenCalled();
    expect(onCompleted).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith('서버가 응답하지 않습니다');
    expect(result.current.saving).toBe(false);
  });

  it('중복으로 빠진 행이 있으면 창을 닫지 않고 결과를 남긴다', async () => {
    mockIndividual.mockResolvedValue({
      added: 1,
      skipped: [{ row: 2, reason: '같은 날짜에 이미 등록됨' }],
    });
    const { result, onClose } = setup();

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    // 무엇이 빠졌는지 읽을 시간을 준다 — 토스트로 흘려보내면 놓친다
    expect(onClose).not.toHaveBeenCalled();
    expect(result.current.skipResult).toMatchObject({ added: 1 });
    expect(result.current.skipResult!.skipped).toHaveLength(1);
  });

  it('단체 유형은 참여인원이 0이면 저장하지 않는다', async () => {
    const { result } = setup();
    act(() => { result.current.switchType('PARTNER'); });

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', partnerName: '이웃센터', headCount: '0' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockPartner).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('참여인원'));
  });

  it('인원·건수 유형은 4칸이 모두 0이고 메모도 없으면 저장하지 않는다', async () => {
    const { result } = setup();
    act(() => { result.current.switchType('AGGREGATE'); });

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockAggregate).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('메모는 최소 하나'));
  });

  it('저장 중에는 close()가 창을 닫지 않는다', async () => {
    let release: (v: unknown) => void = () => {};
    mockIndividual.mockReturnValue(new Promise((r) => { release = r; }));
    const { result, onClose } = setup();

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동' });
    let submitted: Promise<void>;
    act(() => { submitted = result.current.handleSubmit(); });

    expect(result.current.saving).toBe(true);
    act(() => { result.current.close(); });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      release({ added: 1, skipped: [] });
      await submitted!;
    });
  });
});

describe('useRecordBulkRegister — 유료/무료 붙여넣기', () => {
  // 엑셀에서 Ctrl+V 하면 오는 것과 같은 모양의 이벤트.
  function pasteEvent(text: string) {
    return {
      clipboardData: { getData: () => text },
      preventDefault: vi.fn(),
    } as unknown as React.ClipboardEvent<HTMLInputElement>;
  }

  it('유료/무료 열만 복사해 그 칸에 붙여넣을 수 있다', () => {
    // 예전에는 드롭다운(select)이라 붙여넣기 자체가 닿지 않았다.
    const { result } = setup();
    act(() => { result.current.handlePaste(pasteEvent('무료\n유료\n무료'), 0, 'isPaid'); });

    expect(result.current.rows.slice(0, 3).map((r) => r.isPaid)).toEqual(['무료', '유료', '무료']);
  });

  it('free·O 같은 표기도 유료/무료로 맞춘다', () => {
    const { result } = setup();
    act(() => { result.current.handlePaste(pasteEvent('free\nO'), 0, 'isPaid'); });

    expect(result.current.rows.slice(0, 2).map((r) => r.isPaid)).toEqual(['무료', '유료']);
  });

  it('엑셀 한 줄을 첫 칸에 붙여넣으면 유료/무료까지 함께 채워진다', () => {
    const { result } = setup();
    const line = ['한글교실', '2026-03-01', '1', '', '홍길동', '', '무료', '메모'].join('\t');
    act(() => { result.current.handlePaste(pasteEvent(line), 0, 'categoryName'); });

    expect(result.current.rows[0]).toMatchObject({
      categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동', isPaid: '무료', note: '메모',
    });
  });

  it('인원·건수: 옛 배치로 붙여넣어도 활동이 남고, 뒤에 이어 붙인 미상 인원을 보낸다', async () => {
    mockAggregate.mockResolvedValue({ added: 2, skipped: [] });
    const { result } = setup();
    act(() => { result.current.switchType('AGGREGATE'); });
    const old = ['한글교실', '2026-03-01', '1', '1', '2', '3', '4', '캠페인'].join('\t');
    const now = ['한글교실', '2026-03-02', '1', '', '', '', '', '', '30', '5'].join('\t');
    act(() => { result.current.handlePaste(pasteEvent(`${old}\n${now}`), 0, 'categoryName'); });

    await act(async () => { await result.current.handleSubmit(); });

    const sent = mockAggregate.mock.calls[0]![0];
    expect(sent[0]).toMatchObject({ paidFemaleCount: 4, note: '캠페인', freeUnknownCount: 0, paidUnknownCount: 0 });
    expect(sent[1]).toMatchObject({ freeMaleCount: 0, note: null, freeUnknownCount: 30, paidUnknownCount: 5 });
  });

  it('제출할 때 boolean으로 바꿔 보낸다', async () => {
    mockIndividual.mockResolvedValue({ added: 2, skipped: [] });
    const { result } = setup();
    const line = (name: string, paid: string) =>
      ['한글교실', '2026-03-01', '1', '', name, '', paid, ''].join('\t');
    act(() => {
      result.current.handlePaste(
        pasteEvent(line('홍길동', '무료') + '\n' + line('김철수', '유료')),
        0,
        'categoryName',
      );
    });

    await act(async () => { await result.current.handleSubmit(); });

    const payload = mockIndividual.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(payload.map((r) => r.isPaid)).toEqual([false, true]);
  });

  it('못 알아본 값은 지우지 않고 그 행을 짚어준다', async () => {
    // 조용히 빈 값으로 만들면 사용자는 뭐가 빠졌는지 모른 채 저장한다.
    const { result } = setup();
    act(() => { result.current.handlePaste(pasteEvent('유료아님\n'), 0, 'isPaid'); });
    expect(result.current.rows[0]!.isPaid).toBe('유료아님');

    fillFirstRow(result, { categoryName: '한글교실', date: '2026-03-01', clientName: '홍길동' });
    await act(async () => { await result.current.handleSubmit(); });

    expect(mockIndividual).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('1행'));
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('유료'));
  });
});

// 1,600행 표에서 한 글자 칠 때마다 전체가 다시 그려지던 문제.
// 행 컴포넌트(BulkRow)를 memo로 감쌌고, 그게 통하려면 아래 두 가지가 지켜져야 한다.
describe('useRecordBulkRegister — 큰 표에서 다시 그리는 범위', () => {
  it('콜백은 렌더 사이에 같은 참조를 유지한다', () => {
    const { result, rerender } = setup();
    const before = {
      updateCell: result.current.updateCell,
      deleteRow: result.current.deleteRow,
      handlePaste: result.current.handlePaste,
      addRows: result.current.addRows,
    };

    fillFirstRow(result, { categoryName: '한글교실' });
    rerender();

    expect(result.current.updateCell).toBe(before.updateCell);
    expect(result.current.deleteRow).toBe(before.deleteRow);
    expect(result.current.handlePaste).toBe(before.handlePaste);
    expect(result.current.addRows).toBe(before.addRows);
  });

  it('한 칸을 고쳐도 다른 행 객체는 그대로다', () => {
    const { result } = setup();
    const others = result.current.rows.slice(1);

    fillFirstRow(result, { clientName: '홍길동' });

    expect(result.current.rows.slice(1)).toEqual(others);
    result.current.rows.slice(1).forEach((row, i) => {
      expect(row).toBe(others[i]); // 참조까지 같아야 memo가 건너뛴다
    });
  });

  it('유형을 바꾸면 handlePaste는 새 열 순서를 쓴다', () => {
    const { result } = setup();
    const before = result.current.handlePaste;

    act(() => { result.current.switchType('PARTNER'); });

    expect(result.current.handlePaste).not.toBe(before);
  });
});
