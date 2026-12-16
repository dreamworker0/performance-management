import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildMealLogPrintHtml,
  buildMealLogPrintTitle,
  formatLogDate,
  printMealLogs,
} from '../../lib/mealLogPrint';
import type { MealServiceLog } from '../../types/mealServiceLog';

function log(over: Partial<MealServiceLog> = {}): MealServiceLog {
  return {
    id: 'l1',
    organizationId: 'org-1',
    categoryId: 'cat-1',
    categoryName: '식사배달서비스',
    date: '2026-11-30',
    menu: '잡곡밥, 카레, 돈까스',
    photoUrls: ['https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg?alt=media'],
    personnel: '- 포장 : 담당자\n- 배달 : 지원단',
    issues: '',
    unreceivedReason: '- 11/30 : 입원으로 지원 일시중지',
    notes: '- 감염 예방 활동 실시',
    createdById: 'u1',
    createdByName: '영양사',
    createdAt: '2026-11-30T00:00:00Z',
    updatedAt: '2026-11-30T00:00:00Z',
    ...over,
  };
}

const LINE = [{ title: '영양사' }, { title: '담당' }, { title: '팀장' }, { title: '부장' }, { title: '관장' }];

describe('formatLogDate', () => {
  it('날짜에 요일을 붙인다', () => {
    expect(formatLogDate('2026-11-30')).toBe('2026년 11월 30일 월요일');
    expect(formatLogDate('2026-12-06')).toBe('2026년 12월 6일 일요일');
  });
  it('형식이 다르면 그대로 둔다', () => {
    expect(formatLogDate('어제')).toBe('어제');
  });
});

describe('buildMealLogPrintTitle', () => {
  it('하루면 그 날짜, 여러 날이면 첫날_끝날', () => {
    expect(buildMealLogPrintTitle([log()])).toBe('식사배달서비스_운영일지_2026-11-30');
    expect(buildMealLogPrintTitle([log({ date: '2026-11-30' }), log({ date: '2026-11-02' })]))
      .toBe('식사배달서비스_운영일지_2026-11-02_2026-11-30');
  });
});

describe('buildMealLogPrintHtml', () => {
  it('양식의 항목과 일지 내용을 모두 그린다', () => {
    const html = buildMealLogPrintHtml({ logs: [log()], approvalLine: LINE });
    for (const label of ['식사배달서비스 운영일지', '일자', '재적인원', '금일실적', '금월실적', '실적누계', '이용자',
      '금일메뉴', '식단사진', '수행인력', '문제점 및 건의사항', '도시락/밑반찬', '미수령 사유', '기타사항']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('2026년 11월 30일 월요일');
    expect(html).toContain('잡곡밥, 카레, 돈까스');
    expect(html).toContain('<img src="https://firebasestorage.googleapis.com/v0/b/x/o/a.jpg?alt=media"');
  });

  it('결재란 칸 제목은 기관 설정을 따른다', () => {
    const html = buildMealLogPrintHtml({ logs: [log()], approvalLine: LINE });
    const titles = [...html.matchAll(/<th class="approval-title">([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(titles).toEqual(['영양사', '담당', '팀장', '부장', '관장']);
  });

  it('결재란을 숨긴 기관이면 결재란을 그리지 않는다', () => {
    const html = buildMealLogPrintHtml({ logs: [log()], approvalLine: [] });
    expect(html).not.toContain('class="approval"');
  });

  it('빈 항목은 "-"로 적는다', () => {
    const html = buildMealLogPrintHtml({ logs: [log({ issues: '  ' })], approvalLine: LINE });
    expect(html).toMatch(/문제점 및 건의사항<\/th><td colspan="4" class="value center ">-<\/td>/);
  });

  it('여러 건은 날짜순으로 한 장씩', () => {
    const html = buildMealLogPrintHtml({
      logs: [log({ id: 'b', date: '2026-11-30' }), log({ id: 'a', date: '2026-11-02' })],
      approvalLine: LINE,
    });
    expect(html.match(/<section class="sheet">/g)).toHaveLength(2);
    expect(html.indexOf('11월 2일')).toBeLessThan(html.indexOf('11월 30일'));
  });

  it('글 속 HTML 은 그대로 그리지 않는다', () => {
    const html = buildMealLogPrintHtml({
      logs: [log({ menu: '<script>alert(1)</script>', photoUrls: ['javascript:alert(1)', 'https://ok/"onerror="x'] })],
      approvalLine: LINE,
    });
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('"onerror="');
  });

  it('사진이 없으면 안내 글을 적는다', () => {
    const html = buildMealLogPrintHtml({ logs: [log({ photoUrls: [] })], approvalLine: LINE });
    expect(html).toContain('사진 없음');
  });
});

describe('printMealLogs', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('일지가 없으면 창을 열지 않는다', () => {
    const open = vi.spyOn(window, 'open');
    const onError = vi.fn();
    expect(printMealLogs({ logs: [], approvalLine: LINE }, { onError })).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith('출력할 일지가 없습니다.');
  });

  it('팝업이 막히면 알린다', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const onError = vi.fn();
    expect(printMealLogs({ logs: [log()], approvalLine: LINE }, { onError })).toBe(false);
    expect(onError.mock.calls[0]![0]).toContain('팝업');
  });

  it('새 창에 출력물을 쓰고 인쇄 대화상자를 연다', async () => {
    vi.useFakeTimers();
    const write = vi.fn();
    const print = vi.fn();
    const fakeWin = {
      document: { open: vi.fn(), write, close: vi.fn(), readyState: 'complete', images: [] },
      focus: vi.fn(),
      print,
      addEventListener: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(fakeWin as unknown as Window);
    expect(printMealLogs({ logs: [log()], approvalLine: LINE })).toBe(true);
    expect(write.mock.calls[0]![0]).toContain('운영일지');
    await vi.runAllTimersAsync();
    expect(print).toHaveBeenCalled();
  });

  it('사진을 시간 안에 못 불러오면 알리고 그래도 인쇄 창은 연다', async () => {
    vi.useFakeTimers();
    const print = vi.fn();
    const img = { complete: false, addEventListener: vi.fn() };
    const fakeWin = {
      document: { open: vi.fn(), write: vi.fn(), close: vi.fn(), readyState: 'complete', images: [img] },
      focus: vi.fn(),
      print,
      addEventListener: vi.fn(),
    };
    vi.spyOn(window, 'open').mockReturnValue(fakeWin as unknown as Window);
    const onError = vi.fn();
    printMealLogs({ logs: [log()], approvalLine: LINE }, { onError, imageWaitMs: 1000 });
    await vi.runAllTimersAsync();
    expect(onError.mock.calls[0]![0]).toContain('사진');
    expect(print).toHaveBeenCalled();
  });
});
