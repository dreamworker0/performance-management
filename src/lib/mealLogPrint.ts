/**
 * 급식(식사배달) 운영일지 — 결재용 출력물.
 *
 * 기관이 종이로 쓰던 "운영일지" 양식(결재란·일자·실적·금일메뉴·식단사진·수행인력·
 * 문제점·미수령 사유·기타사항) 모양 그대로 인쇄한다. 엑셀이 아니라 인쇄 창을 쓰는 이유는
 * categoryStatsPrint 와 같다 — PC마다 엑셀 열 너비가 달라 양식이 어긋나고, 사진을 칸에
 * 넣으려면 큰 라이브러리가 필요하다. 인쇄 창에서 "PDF로 저장"을 고르면 파일로도 남는다.
 *
 * 일지 한 건 = A4 세로 한 장. 여러 건을 넘기면 날짜순으로 한 장씩 이어서 찍는다.
 * 결재란 칸 제목은 기관 설정(결재 라인)을 따른다 — 기관마다 다르기 때문이다.
 * 실적 칸(재적인원·금일실적·금월실적·실적누계)은 일지에 저장하지 않는 값이라 빈칸으로 둔다.
 */
import type { MealServiceLog } from '../types/mealServiceLog';
import type { ApprovalEntry } from './categoryStatsPrint';

export interface MealLogPrintOptions {
  logs: MealServiceLog[];
  /** 결재란 칸 제목. 비었으면 결재란을 그리지 않는다 */
  approvalLine: ApprovalEntry[];
}

/** 일지 내용 중 출력하는 항목만 */
export type MealLogPrintable = Pick<
  MealServiceLog,
  'id' | 'categoryName' | 'date' | 'menu' | 'photoUrls' | 'personnel' | 'issues' | 'unreceivedReason' | 'notes'
>;

const WEEKDAYS = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 'YYYY-MM-DD' → '2026년 11월 30일 월요일'.
 * 브라우저 시간대에 따라 하루가 밀리지 않도록 UTC 로 요일을 구한다.
 */
export function formatLogDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return date;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const weekday = WEEKDAYS[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
  return `${y}년 ${mo}월 ${d}일 ${weekday}`;
}

/** 출력 문서 제목 — 인쇄 창에서 PDF로 저장할 때 파일 이름이 된다 */
export function buildMealLogPrintTitle(logs: Pick<MealServiceLog, 'categoryName' | 'date'>[]): string {
  if (logs.length === 0) return '운영일지';
  const dates = logs.map((l) => l.date).sort();
  const name = logs[0]!.categoryName || '급식';
  const first = dates[0]!;
  const last = dates[dates.length - 1]!;
  return first === last ? `${name}_운영일지_${first}` : `${name}_운영일지_${first}_${last}`;
}

/** 저장소에 올린 사진 주소만 그린다(다른 주소·스크립트 주소가 섞여도 img 로 새지 않게) */
function isSafePhotoUrl(url: string): boolean {
  return /^https:\/\//i.test(url);
}

/** 여러 줄 글. 비었으면 가운데 "-" */
function textCell(value: string, extraClass = ''): string {
  const v = value.trim();
  if (!v) return `<td colspan="4" class="value center ${extraClass}">-</td>`;
  return `<td colspan="4" class="value ${extraClass}">${escapeHtml(v)}</td>`;
}

function renderApproval(approvalLine: ApprovalEntry[]): string {
  if (approvalLine.length === 0) return '';
  const titles = approvalLine.map((a) => `<th class="approval-title">${escapeHtml(a.title)}</th>`).join('');
  const signs = approvalLine.map(() => '<td class="approval-sign"></td>').join('');
  return `<table class="approval">
      <tr><th rowspan="2" class="approval-head">결<br>재</th>${titles}</tr>
      <tr>${signs}</tr>
    </table>`;
}

function renderSheet(log: MealLogPrintable, approvalLine: ApprovalEntry[]): string {
  const title = `${log.categoryName || '급식'} 운영일지`;
  const photos = (log.photoUrls ?? []).filter(isSafePhotoUrl);
  const photoHtml = photos.length > 0
    ? photos.map((u, i) => `<img src="${escapeHtml(u)}" alt="식단사진 ${i + 1}">`).join('')
    : '<span class="muted">사진 없음</span>';

  return `<section class="sheet">
  <div class="head${approvalLine.length === 0 ? ' no-approval' : ''}">
    <h1>${escapeHtml(title)}</h1>
    ${renderApproval(approvalLine)}
  </div>
  <table class="log">
    <colgroup>
      <col style="width:9%"><col style="width:16%">
      <col style="width:18.75%"><col style="width:18.75%"><col style="width:18.75%"><col style="width:18.75%">
    </colgroup>
    <tr class="row-date"><th colspan="2">일자</th><td colspan="4" class="value center">${escapeHtml(formatLogDate(log.date))}</td></tr>
    <tr class="row-perf">
      <th rowspan="2">실적</th><th>구분</th>
      <th class="sub">재적인원</th><th class="sub">금일실적</th><th class="sub">금월실적</th><th class="sub">실적누계</th>
    </tr>
    <tr class="row-perf"><th>이용자</th><td></td><td></td><td></td><td></td></tr>
    <tr class="row-menu"><th colspan="2">금일메뉴</th>${textCell(log.menu, 'center')}</tr>
    <tr class="row-photo"><th colspan="2">식단사진</th><td colspan="4" class="photo">${photoHtml}</td></tr>
    <tr class="row-personnel"><th colspan="2">수행인력</th>${textCell(log.personnel)}</tr>
    <tr class="row-issues"><th colspan="2">문제점 및 건의사항</th>${textCell(log.issues)}</tr>
    <tr class="row-unreceived"><th colspan="2">도시락/밑반찬<br>미수령 사유</th>${textCell(log.unreceivedReason)}</tr>
    <tr class="row-notes"><th colspan="2">기타사항</th>${textCell(log.notes)}</tr>
  </table>
</section>`;
}

export function buildMealLogPrintHtml({ logs, approvalLine }: MealLogPrintOptions): string {
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  const title = buildMealLogPrintTitle(sorted);
  const sheets = sorted.map((log) => renderSheet(log, approvalLine)).join('\n');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Malgun Gothic', '맑은 고딕', 'Noto Sans KR', sans-serif;
    font-size: 11pt; color: #111; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { break-after: page; page-break-after: always; }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
  .head { display: flex; align-items: stretch; border: 1.5px solid #222; border-bottom: none; }
  .head h1 {
    flex: 1; display: flex; align-items: center; justify-content: center;
    font-size: 18pt; font-weight: 800; letter-spacing: 1px; min-height: 30mm; padding: 4mm;
    word-break: keep-all; text-align: center;
  }
  .approval { border-collapse: collapse; border-left: 1px solid #222; }
  .approval th, .approval td { border: 1px solid #222; text-align: center; font-weight: 400; }
  .approval tr:first-child > * { border-top: none; }
  .approval tr > *:last-child { border-right: none; }
  .approval tr:last-child > * { border-bottom: none; }
  .approval-head { width: 12mm; font-size: 11pt; line-height: 1.6; border-left: none !important; }
  .approval-title { width: 16mm; height: 8mm; font-size: 10.5pt; }
  .approval-sign { height: 22mm; }
  table.log { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1.5px solid #222; }
  table.log th, table.log td { border: 1px solid #222; vertical-align: middle; }
  table.log th { font-weight: 400; text-align: center; padding: 2mm; word-break: keep-all; }
  td.value { padding: 3mm 4mm; white-space: pre-wrap; word-break: keep-all; overflow-wrap: anywhere; line-height: 1.55; }
  td.center { text-align: center; }
  .row-date td, .row-date th, .row-perf td, .row-perf th { height: 12mm; }
  .row-menu > * { height: 22mm; }
  .row-photo > * { height: 86mm; }
  td.photo { text-align: center; padding: 2mm; }
  td.photo img { max-width: 100%; max-height: 82mm; object-fit: contain; vertical-align: middle; margin: 0 1mm; }
  /* 여러 장이면 한 줄에 두 장씩, 두 줄까지 칸 안에 들어가게 줄인다 */
  td.photo img:not(:only-child) { max-width: 48%; max-height: 40mm; margin: 0.5mm; }
  .row-personnel > * { height: 26mm; }
  .row-issues > * { height: 20mm; }
  .row-unreceived > * { height: 24mm; }
  .row-notes > * { height: 24mm; }
  .muted { color: #888; font-size: 10pt; }
  /* 화면 미리보기도 종이 폭(A4 세로 210mm − 좌우 여백 20mm)으로 고정한다 */
  @media screen {
    body { padding: 24px; background: #eee; width: max-content; min-width: 100%; }
    .sheet { box-sizing: content-box; width: 190mm; padding: 10mm; margin: 0 auto 24px; background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.15); }
  }
</style>
</head>
<body>
${sheets}
</body>
</html>`;
}

/** 사진이 다 그려진 뒤에 인쇄한다. 끝까지 안 오는 사진이 있어도 이 시간 뒤에는 인쇄 창을 연다 */
const IMAGE_WAIT_MS = 8000;

/** 사진이 다 불러와지면 true, 시간이 다 돼서 기다림을 그만뒀으면 false */
function waitForImages(doc: Document, timeoutMs: number): Promise<boolean> {
  const pending = Array.from(doc.images).filter((img) => !img.complete);
  if (pending.length === 0) return Promise.resolve(true);
  const all = Promise.all(pending.map((img) => new Promise<void>((resolve) => {
    img.addEventListener('load', () => resolve(), { once: true });
    img.addEventListener('error', () => resolve(), { once: true });
  })));
  const timeout = new Promise<boolean>((resolve) => setTimeout(() => resolve(false), timeoutMs));
  return Promise.race([all.then(() => true), timeout]);
}

/**
 * 운영일지 출력물을 새 창에 띄우고, 사진이 다 그려지면 인쇄 대화상자를 연다.
 * 팝업이 막히면 false를 돌려주고 onError로 알린다.
 */
export function printMealLogs(
  opts: MealLogPrintOptions,
  { onError, imageWaitMs = IMAGE_WAIT_MS }: { onError?: (msg: string) => void; imageWaitMs?: number } = {},
): boolean {
  if (opts.logs.length === 0) {
    onError?.('출력할 일지가 없습니다.');
    return false;
  }
  const html = buildMealLogPrintHtml(opts);
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) {
    onError?.('팝업이 차단되어 출력 창을 열지 못했습니다. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');
    return false;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  const doPrint = () => {
    void waitForImages(win.document, imageWaitMs).then((allLoaded) => {
      if (!allLoaded) onError?.('일부 식단사진을 아직 불러오지 못했습니다. 인쇄 미리보기에서 사진이 빠졌으면 창을 닫고 다시 눌러 주세요.');
      setTimeout(() => { win.focus(); win.print(); }, 300);
    });
  };
  if (win.document.readyState === 'complete') doPrint();
  else win.addEventListener('load', doPrint, { once: true });
  return true;
}
