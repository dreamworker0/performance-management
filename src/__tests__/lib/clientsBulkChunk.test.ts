import { describe, it, expect, vi, beforeEach } from 'vitest';

// apiFetch를 목으로 대체해 청크 단위 요청/병합만 검증한다.
const mockApiFetch = vi.fn();
vi.mock('../../lib/api/client', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

import {
  previewBulkClients,
  bulkCreateClients,
  BULK_CHUNK_SIZE,
  BULK_CREATE_CHUNK_SIZE,
  type BulkClientRow,
  type BulkPreviewResult,
  type BulkCreateResult,
} from '../../lib/api/clients';

beforeEach(() => {
  vi.clearAllMocks();
});

// 요청 본문에서 rows를 꺼낸다.
function parseRows(opts: unknown): BulkClientRow[] {
  const body = (opts as { body?: string }).body ?? '{}';
  return (JSON.parse(body).rows ?? []) as BulkClientRow[];
}

function makeRows(n: number, gen?: (i: number) => Partial<BulkClientRow>): BulkClientRow[] {
  return Array.from({ length: n }, (_, i) => ({
    name: `이용자${i}`,
    birthDate: null,
    phone: null,
    ...(gen?.(i) ?? {}),
  }));
}

describe('previewBulkClients — 자동 분할 + 병합', () => {
  // 서버 청크 응답을 흉내: 받은 rows를 로컬 인덱스로 되돌려준다.
  // name === 'MATCH'인 행에는 dbMatch를 붙여 병합 시 index 재매핑을 검증한다.
  function mockPreviewServer() {
    mockApiFetch.mockImplementation(async (path: string, opts: unknown) => {
      expect(path).toBe('/clients/bulk/preview');
      const rows = parseRows(opts);
      expect(rows.length).toBeLessThanOrEqual(BULK_CHUNK_SIZE);
      const res: BulkPreviewResult = {
        totalRows: rows.length,
        newCount: rows.length,
        intraGroupCount: 0,
        dbMatchCount: 0,
        rows: rows.map((r, i) => ({
          index: i,
          rowNo: i + 1,
          name: r.name,
          birthDate: r.birthDate ?? null,
          phone: r.phone ?? null,
          ...(r.name === 'MATCH'
            ? {
                dbMatch: {
                  kind: 'exact' as const,
                  reason: '일치',
                  clientId: `db-${r.phone}`,
                  clientNumber: 'C',
                  name: r.name,
                  status: 'active',
                  birthDate: r.birthDate ?? null,
                  phone: r.phone ?? null,
                },
              }
            : {}),
        })),
        intraGroups: [],
      };
      return res;
    });
  }

  it('400명 이하는 한 번만 호출한다', async () => {
    mockPreviewServer();
    await previewBulkClients(makeRows(400));
    expect(mockApiFetch).toHaveBeenCalledTimes(1);
  });

  it('900명이면 400+400+100으로 3번 나눠 호출한다', async () => {
    mockPreviewServer();
    await previewBulkClients(makeRows(900));
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
    expect(parseRows(mockApiFetch.mock.calls[0]![1])).toHaveLength(400);
    expect(parseRows(mockApiFetch.mock.calls[1]![1])).toHaveLength(400);
    expect(parseRows(mockApiFetch.mock.calls[2]![1])).toHaveLength(100);
  });

  it('청크별 로컬 인덱스를 전역 인덱스로 재매핑한다', async () => {
    mockPreviewServer();
    const result = await previewBulkClients(makeRows(900));
    expect(result.rows).toHaveLength(900);
    expect(result.totalRows).toBe(900);
    // 전역 인덱스 0..899, rowNo = index+1
    expect(result.rows[0]!.index).toBe(0);
    expect(result.rows[400]!.index).toBe(400);
    expect(result.rows[400]!.rowNo).toBe(401);
    expect(result.rows[899]!.index).toBe(899);
    expect(result.rows[899]!.name).toBe('이용자899');
  });

  it('두 번째 청크의 dbMatch도 전역 인덱스로 보존된다', async () => {
    mockPreviewServer();
    // 500번째 행만 DB 매칭 대상
    const rows = makeRows(900, (i) => (i === 500 ? { name: 'MATCH', phone: '01000000500' } : {}));
    const result = await previewBulkClients(rows);
    const matched = result.rows.find((r) => r.dbMatch);
    expect(matched).toBeDefined();
    expect(matched!.index).toBe(500);
    expect(matched!.dbMatch!.clientId).toBe('db-01000000500');
    expect(result.dbMatchCount).toBe(1);
  });

  it('청크 경계를 넘는 엑셀 내부 중복도 한 그룹으로 묶는다', async () => {
    mockPreviewServer();
    // 0번과 500번이 이름+생년월일+연락처 완전 동일 → 서로 다른 청크에 있어도 한 그룹
    const rows = makeRows(900, (i) =>
      i === 0 || i === 500 ? { name: '동일인', birthDate: '1950-03-15', phone: '010-1111-2222' } : {},
    );
    const result = await previewBulkClients(rows);
    expect(result.intraGroups).toHaveLength(1);
    expect(result.intraGroups[0]!.rowIndexes.sort((a, b) => a - b)).toEqual([0, 500]);
    // 그룹에 속한 두 행에 동일 groupId가 붙는다
    const gid = result.intraGroups[0]!.groupId;
    expect(result.rows[0]!.intraDuplicateGroupId).toBe(gid);
    expect(result.rows[500]!.intraDuplicateGroupId).toBe(gid);
    // 신규 카운트에서는 그룹/매칭 행 제외
    expect(result.newCount).toBe(898);
  });

  // 엑셀 내부 중복 판정은 서버(api/src/lib/clientMatch.ts)와 같은 규칙이어야 한다.
  // 한글 조합형(NFD)·사이 공백은 눈으로 구분되지 않는데, 그대로 비교하면 같은 사람이
  // 두 행으로 남아 새 이용자로 들어간다.
  it('표기만 다른 같은 이름도 한 그룹으로 묶는다', async () => {
    mockPreviewServer();
    const rows = makeRows(900, (i) => {
      if (i === 0) return { name: '한영숙'.normalize('NFC'), birthDate: '1960-02-15', phone: '010-1111-2222' };
      if (i === 500) return { name: '한 영숙'.normalize('NFD'), birthDate: '1960-02-15', phone: '010-1111-2222' };
      return {};
    });

    const result = await previewBulkClients(rows);

    expect(result.intraGroups).toHaveLength(1);
    expect(result.intraGroups[0]!.rowIndexes.sort((a, b) => a - b)).toEqual([0, 500]);
  });

  it('onProgress를 누적값으로 호출한다', async () => {
    mockPreviewServer();
    const progress: Array<[number, number]> = [];
    await previewBulkClients(makeRows(900), (done, total) => progress.push([done, total]));
    expect(progress).toEqual([
      [400, 900],
      [800, 900],
      [900, 900],
    ]);
  });
});

// 등록은 행마다 INSERT(+주소가 있으면 행정동 조회)라 시간이 행 수에 비례한다.
// 미리보기(400)와 같은 크기로 보내면 200행 안팎에서 게이트웨이 타임아웃(60초)에 걸려
// "서버는 등록했는데 화면은 결과를 못 받는" 상태가 됐다. 등록만 더 잘게 나눈다.
describe('bulkCreateClients — 자동 분할 + 결과 병합', () => {
  function mockCreateServer() {
    mockApiFetch.mockImplementation(async (path: string, opts: unknown) => {
      expect(path).toBe('/clients/bulk');
      const rows = parseRows(opts);
      expect(rows.length).toBeLessThanOrEqual(BULK_CREATE_CHUNK_SIZE);
      // 각 청크: 첫 행은 실패, 나머지는 성공으로 응답 (행 번호는 청크 내 1-based)
      const res: BulkCreateResult = {
        successCount: rows.length - 1,
        failedCount: 1,
        skippedCount: 0,
        success: rows.slice(1).map((r, i) => ({
          row: i + 2,
          id: `id-${r.name}`,
          clientNumber: 'C',
          name: r.name,
          action: 'create' as const,
        })),
        failed: [{ row: 1, name: rows[0]!.name, reason: '테스트 실패' }],
      };
      return res;
    });
  }

  it('등록 청크는 미리보기 청크보다 작다', () => {
    // 회귀 지점: 둘이 같으면(400) 200행 등록이 한 요청으로 나가 타임아웃에 걸렸다.
    expect(BULK_CREATE_CHUNK_SIZE).toBeLessThan(BULK_CHUNK_SIZE);
  });

  it('200명도 여러 번 나눠 보낸다', async () => {
    mockCreateServer();
    await bulkCreateClients(makeRows(200));
    expect(mockApiFetch).toHaveBeenCalledTimes(Math.ceil(200 / BULK_CREATE_CHUNK_SIZE));
  });

  it('900명이면 나눠 호출하고 카운트를 합산한다', async () => {
    mockCreateServer();
    const chunks = Math.ceil(900 / BULK_CREATE_CHUNK_SIZE);
    const result = await bulkCreateClients(makeRows(900));
    expect(mockApiFetch).toHaveBeenCalledTimes(chunks);
    // 청크당 실패 1 → 총 chunks, 성공은 나머지
    expect(result.failedCount).toBe(chunks);
    expect(result.successCount).toBe(900 - chunks);
    expect(result.success).toHaveLength(900 - chunks);
    expect(result.failed).toHaveLength(chunks);
  });

  it('행 번호를 청크 오프셋만큼 더해 전역 번호로 만든다', async () => {
    mockCreateServer();
    const result = await bulkCreateClients(makeRows(900));
    // 실패 행: 각 청크의 1번 → 전역 1, 1+size, 1+2*size, ...
    const expectedFailedRows = Array.from(
      { length: Math.ceil(900 / BULK_CREATE_CHUNK_SIZE) },
      (_, i) => i * BULK_CREATE_CHUNK_SIZE + 1,
    );
    expect(result.failed.map((f) => f.row).sort((a, b) => a - b)).toEqual(expectedFailedRows);
    // 두 번째 청크 첫 성공 행(청크 내 2번) → 전역 size+2
    const secondChunkFirstSuccess = result.success.find((s) => s.row === BULK_CREATE_CHUNK_SIZE + 2);
    expect(secondChunkFirstSuccess).toBeDefined();
  });

  it('빈 배열은 서버를 호출하지 않고 빈 결과를 준다', async () => {
    mockCreateServer();
    const result = await bulkCreateClients([]);
    expect(mockApiFetch).not.toHaveBeenCalled();
    expect(result).toEqual({ successCount: 0, failedCount: 0, skippedCount: 0, success: [], failed: [] });
  });

  it('onProgress를 누적값으로 호출한다', async () => {
    mockCreateServer();
    const progress: Array<[number, number]> = [];
    await bulkCreateClients(makeRows(900), (done, total) => progress.push([done, total]));

    const expected: Array<[number, number]> = [];
    for (let done = BULK_CREATE_CHUNK_SIZE; done < 900; done += BULK_CREATE_CHUNK_SIZE) {
      expected.push([done, 900]);
    }
    expected.push([900, 900]);
    expect(progress).toEqual(expected);
  });
});

describe('서버 400 상세(details) 노출', () => {
  it('Zod details를 에러 메시지에 붙여 무엇이 틀렸는지 알린다', async () => {
    mockApiFetch.mockRejectedValue(
      Object.assign(new Error('입력값이 올바르지 않습니다.'), {
        status: 400,
        body: { details: { rows: ['String must contain at most 500 character(s)'] } },
      }),
    );
    await expect(previewBulkClients(makeRows(1))).rejects.toThrow(/500 character/);
  });

  it('details가 없는 에러는 그대로 통과시킨다', async () => {
    mockApiFetch.mockRejectedValue(new Error('서버 오류가 발생했습니다.'));
    await expect(previewBulkClients(makeRows(1))).rejects.toThrow('서버 오류가 발생했습니다.');
  });
});
