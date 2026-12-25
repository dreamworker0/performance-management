import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { PerformanceRecord } from '../../types/performance';

// xlsx 동적 import(`await import('xlsx')`) 모킹 — 파일시스템 접근 없이 넘겨받는 인자만 캡처한다.
const { jsonToSheet, aoaToSheet, sheetAddAoa, bookNew, bookAppendSheet, writeFile } = vi.hoisted(() => ({
  jsonToSheet: vi.fn(() => ({}) as Record<string, unknown>),
  aoaToSheet: vi.fn(() => ({}) as Record<string, unknown>),
  // 참여자 명단은 표를 먼저 만들고 그 위에 머리글을 얹는다(sheet_add_aoa).
  sheetAddAoa: vi.fn(),
  bookNew: vi.fn(() => ({}) as Record<string, unknown>),
  bookAppendSheet: vi.fn(),
  writeFile: vi.fn(),
}));

vi.mock('xlsx', () => {
  const utils = {
    json_to_sheet: jsonToSheet,
    aoa_to_sheet: aoaToSheet,
    sheet_add_aoa: sheetAddAoa,
    book_new: bookNew,
    book_append_sheet: bookAppendSheet,
  };
  return {
    // `const XLSX = await import('xlsx')` → XLSX.utils / XLSX.writeFile (네임스페이스 접근)
    utils,
    writeFile,
    // interop 대비 default 도 동일 shape 로 노출
    default: { utils, writeFile },
  };
});

import {
  downloadPerformanceExcel,
  downloadCategoryStatsExcel,
  downloadAgeStatsExcel,
  downloadCategoryRosterExcel,
  type TableEntry,
  type AgeTableEntry,
} from '../../lib/excelExport';
import type { CategoryRosterRow } from '../../lib/api/statistics';

beforeEach(() => {
  vi.clearAllMocks();
});

// 테스트용 PerformanceRecord 팩토리 — 기본값 위에 부분 override
function makeRecord(over: Partial<PerformanceRecord>): PerformanceRecord {
  return {
    id: 'r1',
    organizationId: 'org1',
    categoryId: 'c1',
    date: '2026-07-01T00:00:00.000Z',
    session: 1,
    recordType: 'INDIVIDUAL',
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
    createdAt: '2026-07-01T00:00:00.000Z',
    category: { id: 'c1', name: '요리교실', path: '사업/문화/요리교실' },
    createdBy: { id: 'u1', name: '홍길동' },
    ...over,
  };
}

describe('downloadPerformanceExcel', () => {
  it('빈 배열이면 onError를 호출하고 false를 반환한다 (엑셀 생성 안 함)', async () => {
    const onError = vi.fn();
    const result = await downloadPerformanceExcel([], '실적내역', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('다운로드할 데이터가 없습니다.');
    expect(jsonToSheet).not.toHaveBeenCalled();
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('null 입력이어도 onError를 호출하고 false를 반환한다', async () => {
    const onError = vi.fn();
    // 런타임 방어 로직(!records) 커버
    const result = await downloadPerformanceExcel(
      null as unknown as PerformanceRecord[],
      '실적내역',
      { onError },
    );

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('다운로드할 데이터가 없습니다.');
  });

  it('INDIVIDUAL 유형: 이용자 이름·번호, 유료/무료, 참가인원 1명을 매핑한다', async () => {
    const rec = makeRecord({
      recordType: 'INDIVIDUAL',
      isPaid: true,
      session: 3,
      note: '비고',
      client: { id: 'cl1', clientNumber: 'A-100', name: '김이용' },
    });

    const result = await downloadPerformanceExcel([rec], '실적내역');
    expect(result).toBe(true);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row['일자']).toBe('2026-07-01');
    expect(row['사업분류']).toBe('사업/문화/요리교실');
    expect(row['사업명']).toBe('요리교실');
    expect(row['실적유형']).toBe('개별');
    expect(row['회차']).toBe(3);
    expect(row['대상자']).toBe('김이용');
    expect(row['대상자번호']).toBe('A-100');
    expect(row['상세정보']).toBe('유료');
    expect(row['참가인원(명)']).toBe(1);
    expect(row['활동']).toBe('비고');
    expect(row['등록자']).toBe('홍길동');

    // 워크북 생성·다운로드 파이프라인 호출 확인
    expect(bookNew).toHaveBeenCalledTimes(1);
    expect(bookAppendSheet).toHaveBeenCalledTimes(1);
    expect(writeFile).toHaveBeenCalledWith(expect.anything(), '실적내역.xlsx');
  });

  it.each([[true, '유료'], [false, '무료'], [null, '미지정']] as const)('개별·출석의 유료/무료 %s 는 "%s"로 적는다', async (isPaid, label) => {
    await downloadPerformanceExcel([
      makeRecord({ recordType: 'INDIVIDUAL', isPaid }),
      makeRecord({ recordType: 'ATTENDANCE', isPaid }),
    ]);
    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows.map((r) => r['상세정보'])).toEqual([label, label]);
  });

  it('ATTENDANCE 유형: client 없으면 대상자/번호는 "-", 무료 표기', async () => {
    const rec = makeRecord({ recordType: 'ATTENDANCE', isPaid: false, client: null });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['실적유형']).toBe('출석부 일괄');
    expect(row['대상자']).toBe('-');
    expect(row['대상자번호']).toBe('-');
    expect(row['상세정보']).toBe('무료');
    expect(row['참가인원(명)']).toBe(1);
  });

  it('STAFF 유형: participant 이름, 상세정보 "-", 참가인원 1명', async () => {
    const rec = makeRecord({
      recordType: 'STAFF',
      participant: { id: 'p1', name: '직원A' },
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['실적유형']).toBe('직원');
    expect(row['대상자']).toBe('직원A');
    expect(row['상세정보']).toBe('-');
    expect(row['참가인원(명)']).toBe(1);
  });

  // 기관이 엑셀에서 교육 시간을 합산해 평가에 낸다(2026-12) — 시간은 숫자 칸이어야 합계가 된다.
  it('STAFF 유형: 교육 시간(숫자)·교육 구분 열을 채운다', async () => {
    const rec = makeRecord({
      recordType: 'STAFF',
      participant: { id: 'p1', name: '직원A' },
      extraValues: { eduHours: 1.5, eduTopic: '학습모임' },
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]['교육시간']).toBe(1.5);
    expect(rows[0]['교육구분']).toBe('학습모임');
    const opts = (jsonToSheet.mock.calls[0] as unknown as unknown[])[1] as { header: string[] };
    expect(opts.header).toContain('교육시간');
    expect(opts.header).toContain('교육구분');
  });

  it('교육 칸이 없는 실적은 교육 열을 비워 둔다', async () => {
    const rec = makeRecord({ recordType: 'INDIVIDUAL', extraValues: { eduHours: 3 } });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    // 직원 실적이 아니면 같은 키가 있어도 쓰지 않는다
    expect(rows[0]['교육시간']).toBe('');
    expect(rows[0]['교육구분']).toBe('');
  });

  it('STAFF 유형: participant 없으면 대상자 "-"', async () => {
    const rec = makeRecord({ recordType: 'STAFF', participant: null });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]['대상자']).toBe('-');
  });

  it('PARTNER 유형: 단체명, headCount, "총 N명" 상세정보', async () => {
    const rec = makeRecord({
      recordType: 'PARTNER',
      headCount: 25,
      partner: { id: 'pt1', name: '봉사단체' },
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['실적유형']).toBe('단체');
    expect(row['대상자']).toBe('봉사단체');
    expect(row['상세정보']).toBe('총 25명');
    expect(row['참가인원(명)']).toBe(25);
  });

  it('PARTNER 유형: partner/headCount 없으면 "-", 0명', async () => {
    const rec = makeRecord({ recordType: 'PARTNER', headCount: null, partner: null });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['대상자']).toBe('-');
    expect(row['상세정보']).toBe('총 0명');
    expect(row['참가인원(명)']).toBe(0);
  });

  it('AGGREGATE 유형: 남녀 유료·무료 카운트 합산과 상세 문자열을 만든다', async () => {
    const rec = makeRecord({
      recordType: 'AGGREGATE',
      freeMaleCount: 2,
      freeFemaleCount: 3,
      paidMaleCount: 1,
      paidFemaleCount: 4,
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['실적유형']).toBe('인원·건수');
    expect(row['대상자']).toBe('인원·건수 실적');
    expect(row['참가인원(명)']).toBe(10); // 2+3+1+4
    expect(row['상세정보']).toBe('무료(남 2/여 3), 유료(남 1/여 4)');
  });

  it('AGGREGATE 유형: 성별 미상을 합계와 상세에 넣는다', async () => {
    const rec = makeRecord({
      recordType: 'AGGREGATE',
      freeMaleCount: 2, freeFemaleCount: 3, paidMaleCount: 1, paidFemaleCount: 4, freeUnknownCount: 30, paidUnknownCount: 0,
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]!['참가인원(명)']).toBe(40);
    expect(rows[0]!['상세정보']).toBe('무료(남 2/여 3/미상 30), 유료(남 1/여 4)');
  });

  it('AGGREGATE 유형: 카운트가 모두 0이면 headCount 폴백을 사용한다', async () => {
    const rec = makeRecord({
      recordType: 'AGGREGATE',
      freeMaleCount: 0,
      freeFemaleCount: 0,
      paidMaleCount: 0,
      paidFemaleCount: 0,
      headCount: 42,
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]['참가인원(명)']).toBe(42);
    expect(rows[0]['상세정보']).toBe('무료(남 0/여 0), 유료(남 0/여 0)');
  });

  it('category.path가 없으면 name으로 폴백하고, note/createdBy 없으면 빈 문자열', async () => {
    const rec = makeRecord({
      recordType: 'INDIVIDUAL',
      isPaid: null,
      note: null,
      client: { id: 'cl1', clientNumber: 'B-1', name: '박이용' },
      category: { id: 'c1', name: '노래교실', path: '' },
      createdBy: undefined,
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    const row = rows[0];
    expect(row['사업분류']).toBe('노래교실'); // path 빈값 → name 폴백
    expect(row['상세정보']).toBe('미지정'); // isPaid null → 무료로 확정된 실적과 섞지 않는다
    expect(row['활동']).toBe('');
    expect(row['등록자']).toBe('');
    expect(row['회차']).toBe(1);
  });

  it('잘못된 날짜 문자열은 원본 문자열을 그대로 반환한다', async () => {
    const rec = makeRecord({
      recordType: 'INDIVIDUAL',
      date: 'not-a-date',
      client: { id: 'cl1', clientNumber: 'B-1', name: '박이용' },
    });

    await downloadPerformanceExcel([rec]);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]['일자']).toBe('not-a-date');
  });

  it('xlsx 처리 중 예외가 발생하면 onError를 호출하고 false를 반환한다', async () => {
    const onError = vi.fn();
    jsonToSheet.mockImplementationOnce(() => {
      throw new Error('boom');
    });

    const rec = makeRecord({
      recordType: 'INDIVIDUAL',
      client: { id: 'cl1', clientNumber: 'B-1', name: '박이용' },
    });
    const result = await downloadPerformanceExcel([rec], '실적내역', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('boom');
  });
});

describe('downloadCategoryStatsExcel', () => {
  const makeStatRow = (over: Record<string, unknown> = {}) => ({
    type: 'row' as const,
    row: {
      path: '사업/문화/요리교실',
      name: '요리교실',
      sessions: 5,
      uniquePaidMale: 1,
      uniquePaidFemale: 2,
      uniqueFreeMale: 3,
      uniqueFreeFemale: 4,
      uniqueClientTotal: 10,
      totalPaidMale: 1,
      totalPaidFemale: 2,
      totalFreeMale: 3,
      totalFreeFemale: 4,
      totalUnknown: 0,
      partnerCount: 2,
      partnerHead: 20,
      staffSessions: 3,
      staffCount: 6,
      target: { totalPeople: 100 },
      ...over,
    },
  });

  it('빈 배열이면 onError 호출 후 false', async () => {
    const onError = vi.fn();
    const result = await downloadCategoryStatsExcel([], ['대분류'], false, '집계', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('다운로드할 데이터가 없습니다.');
    expect(aoaToSheet).not.toHaveBeenCalled();
  });

  it('row 엔트리: 이중 헤더 + 데이터 행 + 달성률 계산을 aoa로 만든다', async () => {
    const entries = [makeStatRow()] as unknown as TableEntry[];
    const result = await downloadCategoryStatsExcel(entries, ['대분류', '중분류'], false, '집계');

    expect(result).toBe(true);

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    // 메인 헤더 + 서브 헤더 + 1 데이터 행
    expect(aoa).toHaveLength(3);
    expect(aoa[0]).toContain('횟수');
    expect(aoa[0]).toContain('실인원');
    expect(aoa[1]).toContain('유료남');

    const dataRow = aoa[2];
    // 계층 2개(대분류/중분류) → path 파츠에서 채움
    expect(dataRow[0]).toBe('사업');
    expect(dataRow[1]).toBe('문화');
    // 마지막 셀은 달성률: totalAll = 1+2+3+4+0 + partnerHead(20) = 30, target 100 → 30%
    expect(dataRow[dataRow.length - 1]).toBe('30%');
    // 단체/직원 표기
    expect(dataRow).toContain('2곳 / 20명');
    expect(dataRow).toContain('3회 / 6명');

    expect(writeFile).toHaveBeenCalledWith(expect.anything(), '집계.xlsx');
  });

  it('isLeafLevel=true면 마지막 계층 셀에 row.name을 넣는다', async () => {
    const entries = [makeStatRow()] as unknown as TableEntry[];
    await downloadCategoryStatsExcel(entries, ['대분류', '중분류'], true, '집계');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    expect(aoa[2][1]).toBe('요리교실'); // 마지막 계층 = name
  });

  it('유료/무료 미지정이 있으면 무료 뒤에 두 칸을 더하고 병합·달성률도 맞춘다', async () => {
    const entries = [makeStatRow({ uniqueUnsetMale: 5, uniqueUnsetFemale: 6, totalUnsetMale: 7, totalUnsetFemale: 8 })] as unknown as TableEntry[];
    await downloadCategoryStatsExcel(entries, ['대분류'], false, '집계');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    const [head, sub, data] = aoa;
    // 머리글·본문 칸 수가 같고, 각 묶음이 제 칸 위에 온다
    expect(new Set(aoa.map((r) => r.length)).size).toBe(1);
    expect(head!.indexOf('실인원')).toBe(2);
    expect(head!.indexOf('연인원')).toBe(9);
    expect(sub!.slice(2, 9)).toEqual(['유료남', '유료여', '무료남', '무료여', '미지정남', '미지정여', '계']);
    expect(data!.slice(2, 16)).toEqual([1, 2, 3, 4, 5, 6, 10, 1, 2, 3, 4, 7, 8, 25]);
    expect(data!.at(-1)).toBe('45%'); // (25 + 단체 20) / 100
    const ws = aoaToSheet.mock.results[0]!.value as { '!merges'?: unknown };
    expect(ws['!merges']).toEqual(expect.arrayContaining([
      { s: { r: 0, c: 2 }, e: { r: 0, c: 8 } },
      { s: { r: 0, c: 9 }, e: { r: 0, c: 15 } },
      { s: { r: 0, c: 18 }, e: { r: 1, c: 18 } },
    ]));
  });

  it('target 없으면 달성률 "-", partnerCount/staffCount 0이면 "-" 표기', async () => {
    const entries = [
      makeStatRow({ target: { totalPeople: 0 }, partnerCount: 0, staffCount: 0 }),
    ] as unknown as TableEntry[];
    await downloadCategoryStatsExcel(entries, ['대분류'], false, '집계');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    const dataRow = aoa[2];
    expect(dataRow[dataRow.length - 1]).toBe('-'); // 달성률
    expect(dataRow).toContain('-'); // 단체/직원 "-"
  });

  it('subtotal 엔트리: label과 소계 값을 채우고 달성률을 계산한다', async () => {
    const subtotal = {
      type: 'subtotal' as const,
      label: '소계',
      sessions: 8,
      uniquePaidMale: 2,
      uniquePaidFemale: 2,
      uniqueFreeMale: 2,
      uniqueFreeFemale: 2,
      uniqueClientTotal: 8,
      totalPaidMale: 5,
      totalPaidFemale: 5,
      totalFreeMale: 5,
      totalFreeFemale: 5,
      totalUnknown: 0,
      partnerCount: 0,
      partnerHead: 0,
      staffSessions: 0,
      staffCount: 0,
      targetTotalPeople: 40,
    };
    const entries = [subtotal] as unknown as TableEntry[];
    await downloadCategoryStatsExcel(entries, ['대분류', '중분류'], false, '집계');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    const dataRow = aoa[2];
    expect(dataRow[0]).toBe('소계');
    expect(dataRow[1]).toBe(''); // 병합될 빈 셀
    // totalAll = 5+5+5+5+0 = 20, target 40 → 50%
    expect(dataRow[dataRow.length - 1]).toBe('50%');
  });

  it('xlsx 예외 시 onError 호출 후 false', async () => {
    const onError = vi.fn();
    aoaToSheet.mockImplementationOnce(() => {
      throw new Error('cat fail');
    });
    const entries = [makeStatRow()] as unknown as TableEntry[];
    const result = await downloadCategoryStatsExcel(entries, ['대분류'], false, '집계', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('cat fail');
  });
});

describe('downloadAgeStatsExcel', () => {
  const makeAgeRow = (over: Record<string, unknown> = {}) => ({
    type: 'row' as const,
    row: {
      categoryId: 'c1',
      categoryName: '요리교실',
      categoryPath: '사업/문화/요리교실',
      ageBand: '30대',
      uniquePaidMale: 1,
      uniquePaidFemale: 2,
      uniqueFreeMale: 3,
      uniqueFreeFemale: 4,
      uniqueTotal: 10,
      totalPaidMale: 1,
      totalPaidFemale: 2,
      totalFreeMale: 3,
      totalFreeFemale: 4,
      total: 10,
      ...over,
    },
  });

  it('빈 배열이면 onError 호출 후 false', async () => {
    const onError = vi.fn();
    const result = await downloadAgeStatsExcel([], ['대분류'], false, '나이대', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('다운로드할 데이터가 없습니다.');
  });

  it('row 엔트리: 나이대·인원 데이터를 aoa로 만든다', async () => {
    const entries = [makeAgeRow()] as unknown as AgeTableEntry[];
    const result = await downloadAgeStatsExcel(entries, ['대분류', '중분류'], false, '나이대');

    expect(result).toBe(true);
    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    expect(aoa).toHaveLength(3);
    expect(aoa[0]).toContain('나이대');
    const dataRow = aoa[2];
    expect(dataRow[0]).toBe('사업');
    expect(dataRow[1]).toBe('문화');
    expect(dataRow[2]).toBe('30대'); // 나이대
    expect(dataRow).toContain(10);
    expect(writeFile).toHaveBeenCalledWith(expect.anything(), '나이대.xlsx');
  });

  it('isLeafLevel=true면 마지막 계층 셀에 categoryName을 넣는다', async () => {
    const entries = [makeAgeRow()] as unknown as AgeTableEntry[];
    await downloadAgeStatsExcel(entries, ['대분류', '중분류'], true, '나이대');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    expect(aoa[2][1]).toBe('요리교실');
  });

  it('subtotal 엔트리: label과 소계 인원 값을 채운다', async () => {
    const subtotal = {
      type: 'subtotal' as const,
      label: '합계',
      uniquePaidMale: 1,
      uniquePaidFemale: 1,
      uniqueFreeMale: 1,
      uniqueFreeFemale: 1,
      uniqueClientTotal: 4,
      totalPaidMale: 2,
      totalPaidFemale: 2,
      totalFreeMale: 2,
      totalFreeFemale: 2,
      totalUnknown: 0,
      total: 8,
    };
    const entries = [subtotal] as unknown as AgeTableEntry[];
    await downloadAgeStatsExcel(entries, ['대분류'], false, '나이대');

    const aoa = (aoaToSheet.mock.calls[0] as unknown as unknown[])[0] as Array<Array<string | number | null>>;
    const dataRow = aoa[2];
    expect(dataRow[0]).toBe('합계');
    expect(dataRow).toContain(8); // total
  });

  it('xlsx 예외 시 onError 호출 후 false', async () => {
    const onError = vi.fn();
    aoaToSheet.mockImplementationOnce(() => {
      throw new Error('sheet fail');
    });
    const entries = [makeAgeRow()] as unknown as AgeTableEntry[];
    const result = await downloadAgeStatsExcel(entries, ['대분류'], false, '나이대', { onError });

    expect(result).toBe(false);
    expect(onError).toHaveBeenCalledWith('sheet fail');
  });
});

// 사업별 참여자 명단 — 집계표가 아니라 사람 목록이다. 보고서에 그대로 붙일 수 있어야 한다.
describe('downloadCategoryRosterExcel', () => {
  function rosterRow(over: Partial<CategoryRosterRow> = {}): CategoryRosterRow {
    return {
      clientId: 'c1',
      clientNumber: 'NUM-0001',
      name: '강보기',
      gender: 'female',
      birthDate: '1960-05-10',
      age: 66,
      phone: '010-1234-5678',
      visits: 3,
      firstDate: '2026-03-02',
      lastDate: '2026-04-06',
      categoryNames: ['한글교실'],
      ...over,
    };
  }

  const META = {
    categoryLabel: '한글교실',
    from: '2026-01-01',
    to: '2026-12-31',
    unnamedRecords: 0,
  };

  it('한 줄에 한 사람씩, 연락처까지 담는다', async () => {
    const ok = await downloadCategoryRosterExcel([rosterRow()], META);

    expect(ok).toBe(true);
    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      번호: 1,
      이름: '강보기',
      이용자번호: 'NUM-0001',
      성별: '여',
      생년월일: '1960-05-10',
      나이: 66,
      연락처: '010-1234-5678',
      '참여 횟수': 3,
      '첫 참여일': '2026-03-02',
      '마지막 참여일': '2026-04-06',
    });
  });

  it('연락처가 없는 사람은 빈 칸으로 둔다', async () => {
    await downloadCategoryRosterExcel([rosterRow({ phone: null })], META);

    const rows = (jsonToSheet.mock.calls[0] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(rows[0]!.연락처).toBe('');
  });

  it('파일 안에도 사업명·기간·인원을 적는다 — 파일명은 인쇄하면 사라진다', async () => {
    await downloadCategoryRosterExcel([rosterRow(), rosterRow({ clientId: 'c2', visits: 1 })], META);

    const head = (sheetAddAoa.mock.calls[0] as unknown as unknown[])[1] as string[][];
    expect(head[0]![0]).toBe('한글교실 참여자 명단');
    expect(head[1]!.join(' ')).toContain('2026-01-01 ~ 2026-12-31');
    expect(head[1]!.join(' ')).toContain('실인원 2명');
    expect(head[1]!.join(' ')).toContain('연인원 4명');
  });

  it('이름이 남지 않는 실적이 있으면 파일에도 그 수를 적는다', async () => {
    await downloadCategoryRosterExcel([rosterRow()], { ...META, unnamedRecords: 12 });

    const head = (sheetAddAoa.mock.calls[0] as unknown as unknown[])[1] as string[][];
    expect(head[1]!.join(' ')).toContain('12건');
  });

  it('참여 단체는 "참여 단체" 시트에 단체마다 한 줄로 담고, 실인원·연인원에 더한다', async () => {
    await downloadCategoryRosterExcel([rosterRow()], {
      ...META,
      partnerRows: [
        { partnerId: 'p1', name: '들녘', partnerType: '상가', visits: 2, headCount: 21, firstDate: '2026-10-02', lastDate: '2026-10-06', categoryNames: ['한글교실'] },
      ],
    });

    const partnerSheet = (jsonToSheet.mock.calls[1] as unknown as unknown[])[0] as Record<string, unknown>[];
    expect(partnerSheet[0]).toMatchObject({ 번호: 1, 단체명: '들녘', 단체유형: '상가', '참여 횟수': 2, '참여 인원': 21 });

    const head = (sheetAddAoa.mock.calls[0] as unknown as unknown[])[1] as string[][];
    expect(head[1]!.join(' ')).toContain('실인원 2명');  // 이용자 1 + 단체 1
    expect(head[1]!.join(' ')).toContain('연인원 24명'); // 3 + 21
  });

  it('명단이 비어 있으면 파일을 만들지 않고 이유를 알린다', async () => {
    const onError = vi.fn();
    const ok = await downloadCategoryRosterExcel([], META, '파일', { onError });

    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith('내려받을 명단이 없습니다.');
    expect(writeFile).not.toHaveBeenCalled();
  });
});
