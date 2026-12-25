import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildCategoryStatsPrintHtml,
  buildPrintTitle,
  printCategoryStatsReport,
  resolveApprovalLine,
  selectPrintEntries,
  DEFAULT_APPROVAL_LINE,
  type CategoryStatsPrintOptions,
} from '../../lib/categoryStatsPrint';
import type { TableEntry } from '../../lib/excelExport';
import type { CategoryStatRow } from '../../lib/api/statistics';

function statRow(over: Partial<CategoryStatRow> = {}): TableEntry {
  const row: CategoryStatRow = {
    categoryId: 'c1',
    name: '요리교실',
    path: '답십리전농동팀/공간개방사업/문화행사/요리교실',
    sessions: 2,
    uniquePaidMale: 0,
    uniquePaidFemale: 0,
    uniqueFreeMale: 6,
    uniqueFreeFemale: 11,
    uniqueUnknown: 0,
    uniqueClientTotal: 17,
    totalPaidMale: 0,
    totalPaidFemale: 0,
    totalFreeMale: 6,
    totalFreeFemale: 11,
    totalUnknown: 0,
    partnerCount: 0,
    partnerHead: 0,
    staffSessions: 0,
    staffCount: 0,
    uniqueTotal: 17,
    totalAll: 17,
    target: { count: null, uniquePeople: null, totalPeople: 14 },
    ...over,
  };
  return { type: 'row', row };
}

const ZERO = {
  sessions: 0, uniqueFreeMale: 0, uniqueFreeFemale: 0, uniqueClientTotal: 0,
  totalFreeMale: 0, totalFreeFemale: 0, uniqueTotal: 0, totalAll: 0,
};

function subtotal(over: Partial<Extract<TableEntry, { type: 'subtotal' }>> = {}): TableEntry {
  return {
    type: 'subtotal',
    label: '답십리전농동팀 > 공간개방사업 소계',
    sessions: 2,
    uniquePaidMale: 0, uniquePaidFemale: 0, uniqueFreeMale: 6, uniqueFreeFemale: 11, uniqueClientTotal: 17,
    totalPaidMale: 0, totalPaidFemale: 0, totalFreeMale: 6, totalFreeFemale: 11, totalUnknown: 0,
    partnerCount: 0, partnerHead: 0, staffSessions: 0, staffCount: 0,
    targetTotalPeople: 50,
    ...over,
  };
}

function baseOptions(over: Partial<CategoryStatsPrintOptions> = {}): CategoryStatsPrintOptions {
  return {
    entries: [statRow()],
    headerCols: ['대분류', '중분류', '소분류', '세부 프로그램'],
    isLeafLevel: true,
    orgName: '행복종합사회복지관',
    scopeLabel: '답십리전농동팀',
    levelLabel: '세부 프로그램별',
    from: '2026-11-23',
    to: '2026-11-29',
    approvalLine: [{ title: '담당' }, { title: '팀장' }, { title: '관장' }],
    printedBy: '김담당',
    printedAt: new Date(2026, 10, 30, 9, 5),
    ...over,
  };
}

describe('resolveApprovalLine', () => {
  it('"결재란 숨김"이면 결재란을 그리지 않는다', () => {
    expect(resolveApprovalLine([{ title: '담당' }], true)).toEqual([]);
  });

  it('설정이 없거나 제목이 모두 비었으면 기본값(담당·팀장)', () => {
    expect(resolveApprovalLine(null, false)).toEqual(DEFAULT_APPROVAL_LINE);
    expect(resolveApprovalLine([{ title: '  ' }], null)).toEqual(DEFAULT_APPROVAL_LINE);
  });

  it('기관이 정한 결재 라인을 순서대로 쓰고 빈 칸은 뺀다', () => {
    expect(resolveApprovalLine([{ title: '담당' }, { title: '' }, { title: '관장' }], false))
      .toEqual([{ title: '담당' }, { title: '관장' }]);
  });
});

describe('selectPrintEntries', () => {
  const entries = [
    statRow(),
    statRow({ categoryId: 'c2', name: '장안 잡월드', ...ZERO }),
    subtotal(),
    subtotal({ label: '빈 소계', ...ZERO, targetTotalPeople: 30 }),
  ];

  it('기본은 화면과 같은 행을 모두 출력한다', () => {
    expect(selectPrintEntries(entries, false)).toHaveLength(4);
  });

  it('"실적 없는 행 빼기"는 숫자가 모두 0인 행·소계만 뺀다', () => {
    const kept = selectPrintEntries(entries, true);
    expect(kept).toHaveLength(2);
    expect(kept[0]).toBe(entries[0]);
    expect(kept[1]).toBe(entries[2]);
  });

  it('단체·직원 실적만 있는 행은 빼지 않는다', () => {
    const partnerOnly = statRow({ ...ZERO, partnerCount: 1, partnerHead: 12 });
    const staffOnly = statRow({ ...ZERO, staffSessions: 1, staffCount: 3 });
    expect(selectPrintEntries([partnerOnly, staffOnly], true)).toHaveLength(2);
  });
});

describe('buildCategoryStatsPrintHtml', () => {
  it('제목·기관·사업·기간·집계 기준과 출력 정보를 적는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions());
    expect(html).toContain('<h1>사업 실적 보고</h1>');
    expect(html).toContain('행복종합사회복지관');
    expect(html).toContain('답십리전농동팀');
    expect(html).toContain('2026-11-23 ~ 2026-11-29');
    expect(html).toContain('세부 프로그램별');
    expect(html).toContain('출력 2026-11-30 09:05 · 출력자 김담당');
    expect(html).toContain('size: A4 landscape');
  });

  it('결재란에 기관이 정한 칸을 순서대로 그린다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions());
    expect(html).toContain('class="approval"');
    const titles = [...html.matchAll(/class="approval-title">([^<]*)</g)].map((m) => m[1]);
    expect(titles).toEqual(['담당', '팀장', '관장']);
  });

  it('결재 라인이 비었으면 결재란을 그리지 않는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions({ approvalLine: [] }));
    expect(html).not.toContain('class="approval"');
  });

  it('행의 숫자·달성률이 화면 계산과 같다 (연인원 17 + 단체 0 / 목표 14 = 121%)', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions());
    const row = html.split('<tbody>')[1];
    const nums = [...row.matchAll(/class="num[^"]*">([^<]*)</g)].map((m) => m[1]);
    expect(nums).toEqual(['2', '0', '0', '6', '11', '17', '0', '0', '6', '11', '17', '-', '-', '121%']);
  });

  it('세부 단계에서는 마지막 분류 칸에 사업 이름을, 그 위 칸에는 경로를 쓴다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions());
    const labels = [...html.split('<tbody>')[1].matchAll(/class="label">([^<]*)</g)].map((m) => m[1]);
    expect(labels).toEqual(['답십리전농동팀', '공간개방사업', '문화행사', '요리교실']);
  });

  it('소계는 분류 칸을 합쳐 한 칸에 적는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions({ entries: [statRow(), subtotal()] }));
    expect(html).toContain('<td colspan="4" class="label">답십리전농동팀 &gt; 공간개방사업 소계</td>');
  });

  it('단체·직원 실적은 "곳/명", "회/명"으로 적는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions({
      entries: [statRow({ partnerCount: 2, partnerHead: 20, staffSessions: 3, staffCount: 6 })],
    }));
    expect(html).toContain('2곳/20명');
    expect(html).toContain('3회/6명');
  });

  it('사업 이름 등 사용자 입력은 HTML로 해석되지 않게 바꿔 적는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions({
      entries: [statRow({ name: '<img src=x onerror=alert(1)>' })],
      approvalLine: [{ title: '<b>팀장</b>' }],
    }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;팀장&lt;/b&gt;');
  });

  it('출력할 행이 없으면 안내 문구를 넣는다', () => {
    const html = buildCategoryStatsPrintHtml(baseOptions({
      entries: [statRow(ZERO)],
      hideEmptyRows: true,
    }));
    expect(html).toContain('이 기간에 실적이 있는 사업이 없습니다.');
  });

  it('사업을 고르지 않았으면 "전체 사업"으로 적는다', () => {
    expect(buildCategoryStatsPrintHtml(baseOptions({ scopeLabel: '' }))).toContain('<dd>전체 사업</dd>');
    expect(buildPrintTitle('', '2026-11-23', '2026-11-29')).toBe('사업실적보고_전체 사업_2026-11-23_2026-11-29');
  });
});

describe('printCategoryStatsReport', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('팝업이 막히면 false를 돌려주고 안내한다', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const onError = vi.fn();
    expect(printCategoryStatsReport(baseOptions(), { onError })).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('팝업'));
  });

  it('새 창에 출력물을 쓰고 인쇄 대화상자를 연다', () => {
    vi.useFakeTimers();
    const print = vi.fn();
    const write = vi.fn();
    const fakeWin = {
      document: { open: vi.fn(), write, close: vi.fn(), readyState: 'complete' },
      focus: vi.fn(),
      print,
      addEventListener: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(fakeWin as unknown as Window);

    expect(printCategoryStatsReport(baseOptions())).toBe(true);
    expect(write).toHaveBeenCalledWith(expect.stringContaining('사업 실적 보고'));
    vi.runAllTimers();
    expect(print).toHaveBeenCalledTimes(1);
  });
});

describe('성별 미상 안내', () => {
  it('미상이 있을 때만 계에 들어 있다고 적는다', () => {
    const text = '계에는 성별 미상 인원이 들어 있어';
    expect(buildCategoryStatsPrintHtml(baseOptions({ entries: [statRow({ totalUnknown: 30 })] }))).toContain(text);
    expect(buildCategoryStatsPrintHtml(baseOptions())).not.toContain(text);
  });
});

describe('유료/무료 미지정 칸', () => {
  const cellsOf = (html: string) => {
    const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table.stats')!;
    const [head, sub] = Array.from(table.querySelectorAll('thead tr'));
    return {
      spans: Array.from(head!.querySelectorAll('th[colspan]')).map((th) => th.getAttribute('colspan')),
      labels: Array.from(sub!.querySelectorAll('th')).map((th) => th.textContent),
      nums: Array.from(table.querySelectorAll('tbody tr:first-child td.num')).map((td) => td.textContent),
      strong: Array.from(table.querySelectorAll('tbody tr:first-child td.strong')).map((td) => td.textContent),
    };
  };

  it('미지정이 없으면 지금까지와 같은 칸이다', () => {
    const { spans, labels } = cellsOf(buildCategoryStatsPrintHtml(baseOptions()));
    expect(spans).toEqual(['5', '5']);
    expect(labels).not.toContain('미지정남');
  });

  it('있으면 무료 뒤에 따로 보이고 계에 들어간다', () => {
    const entries = [statRow({
      uniqueFreeMale: 6, uniqueFreeFemale: 8, uniqueUnsetMale: 0, uniqueUnsetFemale: 3,
      totalFreeMale: 6, totalFreeFemale: 8, totalUnsetMale: 0, totalUnsetFemale: 3,
    })];
    const { spans, labels, nums, strong } = cellsOf(buildCategoryStatsPrintHtml(baseOptions({ entries })));
    expect(spans).toEqual(['7', '7']);
    expect(labels).toHaveLength(14);
    expect(nums.slice(0, 15)).toEqual(['2', '0', '0', '6', '8', '0', '3', '17', '0', '0', '6', '8', '0', '3', '17']);
    expect(strong).toEqual(['17', '17']);
  });
});
