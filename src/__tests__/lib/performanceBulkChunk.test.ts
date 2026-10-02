import { describe, it, expect, vi, beforeEach } from 'vitest';

// apiFetch를 목으로 대체해 청크 단위 요청/병합만 검증한다.
const mockApiFetch = vi.fn();
vi.mock('../../lib/api/client', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

import {
  BULK_ROW_CHUNK_SIZE,
  createBulkIndividual,
  createBulkAggregate,
  createBulkPartner,
  type BulkIndividualRow,
} from '../../lib/api/performance';

beforeEach(() => {
  vi.clearAllMocks();
});

function body(opts: unknown): { rows: unknown[]; rowOffset?: number } {
  return JSON.parse((opts as { body?: string }).body ?? '{}');
}

function makeRows(n: number): BulkIndividualRow[] {
  return Array.from({ length: n }, (_, i) => ({
    categoryId: 'cat-1',
    date: '2026-01-02',
    session: 1,
    clientName: `이용자${i + 1}`,
  }));
}

// 서버 응답 흉내: 받은 행 수만큼 저장했다고 답한다.
function mockOk() {
  mockApiFetch.mockImplementation(async (_path: string, opts: unknown) => {
    const { rows } = body(opts);
    return { added: rows.length, requested: rows.length, skipped: [] };
  });
}

describe('실적 일괄 등록 — 서버 상한(500행)에 맞춰 잘라 보낸다', () => {
  it('1,674행을 400행씩 나눠 보내고 결과를 합산한다', async () => {
    mockOk();
    const res = await createBulkIndividual(makeRows(1674));

    expect(mockApiFetch).toHaveBeenCalledTimes(5); // 400*4 + 74
    const sizes = mockApiFetch.mock.calls.map((c) => body(c[1]).rows.length);
    expect(sizes).toEqual([400, 400, 400, 400, 74]);
    expect(sizes.every((n) => n <= BULK_ROW_CHUNK_SIZE)).toBe(true);
    expect(res.added).toBe(1674);
    expect(res.requested).toBe(1674);
  });

  it('청크마다 rowOffset을 보내 서버가 전체 기준 행 번호를 셀 수 있게 한다', async () => {
    mockOk();
    await createBulkIndividual(makeRows(900));

    const offsets = mockApiFetch.mock.calls.map((c) => body(c[1]).rowOffset);
    expect(offsets).toEqual([0, 400, 800]);
  });

  it('상한 이하면 한 번만 보낸다', async () => {
    mockOk();
    await createBulkIndividual(makeRows(278));
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
    expect(body(mockApiFetch.mock.calls[0]![1]).rowOffset).toBe(0);
  });

  it('진행률은 보낸 누적 행 수로 올라간다', async () => {
    mockOk();
    const seen: Array<[number, number]> = [];
    await createBulkIndividual(makeRows(900), (done, total) => seen.push([done, total]));
    expect(seen).toEqual([[400, 900], [800, 900], [900, 900]]);
  });

  it('건너뛴 행(중복)은 청크를 넘어 모두 모은다', async () => {
    let call = 0;
    mockApiFetch.mockImplementation(async (_path: string, opts: unknown) => {
      const { rows, rowOffset = 0 } = body(opts);
      call += 1;
      return {
        added: rows.length - 1,
        requested: rows.length,
        // 서버는 rowOffset을 더한 전체 기준 번호를 돌려준다.
        skipped: [{ index: rowOffset, rowNo: rowOffset + 1, label: `${call}번째 청크`, reason: '이미 등록된 실적입니다.' }],
      };
    });

    const res = await createBulkIndividual(makeRows(900));
    expect(res.skipped?.map((s) => s.rowNo)).toEqual([1, 401, 801]);
    expect(res.added).toBe(897);
  });

  it('중간 청크가 실패하면 이미 저장된 건수를 알려준다', async () => {
    mockApiFetch.mockImplementation(async (_path: string, opts: unknown) => {
      const { rowOffset = 0 } = body(opts);
      if (rowOffset >= 400) throw new Error('401번째 행 date: 형식이 올바르지 않습니다.');
      return { added: 400, requested: 400, skipped: [] };
    });

    await expect(createBulkIndividual(makeRows(900))).rejects.toThrow(
      /401번째 행.*앞의 400건은 저장됐습니다/s,
    );
  });

  it('서버가 돌려준 행별 오류를 전부, 전체 기준 위치로 넘긴다', async () => {
    // 서버 400 본문: { error: 첫 메시지, errors: [{ index(청크 안 위치), message }] }
    mockApiFetch.mockImplementation(async (_path: string, opts: unknown) => {
      const { rowOffset = 0 } = body(opts);
      if (rowOffset === 0) return { added: 400, requested: 400, skipped: [] };
      throw Object.assign(new Error('419행: 이용자 "이유진"를 찾을 수 없습니다.'), {
        status: 400,
        body: {
          error: '419행: 이용자 "이유진"를 찾을 수 없습니다.',
          errors: [
            { index: 18, message: '419행: 이용자 "이유진"를 찾을 수 없습니다.' },
            { index: 19, message: '420행: 이용자 "박서준"를 찾을 수 없습니다.' },
          ],
        },
      });
    });

    const err = await createBulkIndividual(makeRows(900)).catch((e: unknown) => e);
    expect((err as { rowErrors?: unknown }).rowErrors).toEqual([
      { index: 418, message: '419행: 이용자 "이유진"를 찾을 수 없습니다.' },
      { index: 419, message: '420행: 이용자 "박서준"를 찾을 수 없습니다.' },
    ]);
  });

  it('집계·단체도 같은 경로로 잘라 보낸다', async () => {
    mockOk();
    await createBulkAggregate(
      Array.from({ length: 500 }, () => ({
        categoryId: 'cat-1',
        date: '2026-01-02',
        freeMaleCount: 1,
        freeFemaleCount: 0,
        paidMaleCount: 0,
        paidFemaleCount: 0,
      })),
    );
    expect(mockApiFetch.mock.calls.map((c) => body(c[1]).rows.length)).toEqual([400, 100]);

    mockApiFetch.mockClear();
    await createBulkPartner(
      Array.from({ length: 401 }, () => ({
        categoryId: 'cat-1',
        date: '2026-01-02',
        partnerName: '방화초등학교',
        headCount: 10,
      })),
    );
    expect(mockApiFetch.mock.calls.map((c) => body(c[1]).rows.length)).toEqual([400, 1]);
  });
});
