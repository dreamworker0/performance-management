/**
 * 사업 분류별 실적 — 결재용 출력물.
 *
 * 팀마다 주 1회 실적표를 뽑아 종이로 결재받는 데 쓴다. 엑셀로 내보낸 뒤 결재란을 손으로
 * 그려 넣던 일을 없앤다. 엑셀이 아니라 인쇄 창을 쓰는 이유: 엑셀은 PC마다 열 너비·줄바꿈이
 * 달라 결재 양식이 매번 어긋난다. 인쇄 창에서 "PDF로 저장"을 고르면 파일로도 남는다.
 *
 * 표의 숫자는 화면·엑셀 집계표와 **같은 계산**을 따른다(같은 entries를 받는다).
 * 결재 서류와 화면 숫자가 다르면 그것만으로 결재가 막힌다.
 */
import type { TableEntry } from './excelExport';
import { hasUnset, unsetVisits, type UnsetFigures } from './paidUnset';

export interface ApprovalEntry {
  title: string;
}

export interface CategoryStatsPrintOptions {
  entries: TableEntry[];
  /** 분류 열 머리글 (예: 대분류·중분류·…) */
  headerCols: string[];
  isLeafLevel: boolean;
  orgName: string;
  /** 고른 사업 이름 (예: "답십리전농동팀"). 고르지 않았으면 빈 문자열 */
  scopeLabel: string;
  /** 집계 기준 (예: "세부 프로그램별") */
  levelLabel: string;
  from: string;
  to: string;
  /** 결재란 칸 제목. 비었으면 결재란을 그리지 않는다 */
  approvalLine: ApprovalEntry[];
  /** 실적이 하나도 없는 행을 뺀다 */
  hideEmptyRows?: boolean;
  printedBy?: string;
  printedAt?: Date;
}

/** 기관 설정에 결재 라인이 없을 때 쓰는 기본값 — 기관 설정 화면의 기본값과 같다 */
export const DEFAULT_APPROVAL_LINE: ApprovalEntry[] = [{ title: '담당' }, { title: '팀장' }];

/**
 * 기관 설정값을 출력에 쓸 결재 라인으로 바꾼다.
 * "PDF 결재란 숨김"이면 빈 배열(결재란 없음), 설정이 없으면 기본값.
 */
export function resolveApprovalLine(
  approvalLine: ApprovalEntry[] | null | undefined,
  hideApprovalLine: boolean | null | undefined,
): ApprovalEntry[] {
  if (hideApprovalLine) return [];
  const titled = (approvalLine ?? []).filter((a) => a.title?.trim());
  return titled.length > 0 ? titled : DEFAULT_APPROVAL_LINE;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 행·소계가 공통으로 가진 숫자 */
interface Figures extends UnsetFigures {
  sessions: number;
  uniquePaidMale: number;
  uniquePaidFemale: number;
  uniqueFreeMale: number;
  uniqueFreeFemale: number;
  uniqueClientTotal: number;
  totalPaidMale: number;
  totalPaidFemale: number;
  totalFreeMale: number;
  totalFreeFemale: number;
  totalUnknown: number;
  partnerCount: number;
  partnerHead: number;
  staffSessions: number;
  staffCount: number;
  target: number | null;
}

function figuresOf(entry: TableEntry): Figures {
  if (entry.type === 'row') {
    const r = entry.row;
    return { ...r, target: r.target.totalPeople };
  }
  return { ...entry, target: entry.targetTotalPeople };
}

function isEmpty(f: Figures): boolean {
  return f.sessions === 0
    && f.uniqueClientTotal === 0
    && f.totalPaidMale + f.totalPaidFemale + f.totalFreeMale + f.totalFreeFemale + unsetVisits(f) + f.totalUnknown === 0
    && f.partnerHead === 0
    && f.staffCount === 0;
}

/** 화면 표와 같은 순서·같은 계산의 숫자 칸 */
function figureCells(f: Figures, showUnset: boolean): string[] {
  const totalVisits = f.totalPaidMale + f.totalPaidFemale + f.totalFreeMale + f.totalFreeFemale + unsetVisits(f) + f.totalUnknown;
  const achieved = totalVisits + f.partnerHead;
  const pct = f.target && f.target > 0 ? `${Math.round((achieved / f.target) * 100)}%` : '-';
  const unset = (male?: number, female?: number) => (showUnset ? [String(male ?? 0), String(female ?? 0)] : []);
  return [
    String(f.sessions),
    String(f.uniquePaidMale), String(f.uniquePaidFemale), String(f.uniqueFreeMale), String(f.uniqueFreeFemale),
    ...unset(f.uniqueUnsetMale, f.uniqueUnsetFemale),
    String(f.uniqueClientTotal),
    String(f.totalPaidMale), String(f.totalPaidFemale), String(f.totalFreeMale), String(f.totalFreeFemale),
    ...unset(f.totalUnsetMale, f.totalUnsetFemale),
    String(totalVisits),
    f.partnerCount > 0 ? `${f.partnerCount}곳/${f.partnerHead}명` : '-',
    f.staffCount > 0 ? `${f.staffSessions}회/${f.staffCount}명` : '-',
    pct,
  ];
}

function renderFigureTds(f: Figures, showUnset: boolean): string {
  // 굵게 쓰는 열(실인원 계·연인원 계) — 미지정 두 칸이 끼면 그만큼 뒤로 밀린다.
  const bold = showUnset ? [7, 14] : [5, 10];
  return figureCells(f, showUnset)
    .map((v, i) => `<td class="num${bold.includes(i) ? ' strong' : ''}">${escapeHtml(v)}</td>`)
    .join('');
}

function renderApproval(line: ApprovalEntry[]): string {
  if (line.length === 0) return '';
  return `
    <table class="approval">
      <tr>
        <th rowspan="2" class="approval-head">결<br>재</th>
        ${line.map((a) => `<td class="approval-title">${escapeHtml(a.title)}</td>`).join('')}
      </tr>
      <tr>${line.map(() => '<td class="approval-sign"></td>').join('')}</tr>
    </table>`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 출력할 행만 남긴다. 실적 없는 행을 빼도 소계 숫자(달성률 포함)는 그대로 둔다 */
export function selectPrintEntries(entries: TableEntry[], hideEmptyRows: boolean): TableEntry[] {
  if (!hideEmptyRows) return entries;
  return entries.filter((e) => !isEmpty(figuresOf(e)));
}

/** 출력 문서 제목 — 인쇄 창에서 PDF로 저장할 때 파일 이름이 된다 */
export function buildPrintTitle(scopeLabel: string, from: string, to: string): string {
  return `사업실적보고_${scopeLabel || '전체 사업'}_${from}_${to}`;
}

export function buildCategoryStatsPrintHtml(opts: CategoryStatsPrintOptions): string {
  const {
    headerCols, isLeafLevel, orgName, scopeLabel, levelLabel, from, to,
    approvalLine, hideEmptyRows = false, printedBy, printedAt = new Date(),
  } = opts;
  const entries = selectPrintEntries(opts.entries, hideEmptyRows);
  const hierarchyCount = headerCols.length;

  // 화면 표와 같이, 미지정이 있을 때만 칸을 늘린다.
  const showUnset = hasUnset(entries.map(figuresOf));
  const paidLabels = ['유료남', '유료여', '무료남', '무료여', ...(showUnset ? ['미지정남', '미지정여'] : []), '계'];
  const span = paidLabels.length;
  const bodyRows = entries.map((entry) => {
    if (entry.type === 'subtotal') {
      return `<tr class="subtotal">
        <td colspan="${hierarchyCount}" class="label">${escapeHtml(entry.label)}</td>
        ${renderFigureTds(figuresOf(entry), showUnset)}
      </tr>`;
    }
    const r = entry.row;
    const parts = r.path.split('/').filter(Boolean);
    const labels = Array.from({ length: hierarchyCount }, (_, i) =>
      (isLeafLevel && i === hierarchyCount - 1 ? r.name : parts[i] || '-'));
    return `<tr>
      ${labels.map((l) => `<td class="label">${escapeHtml(l)}</td>`).join('')}
      ${renderFigureTds(figuresOf(entry), showUnset)}
    </tr>`;
  }).join('');

  // 표에는 미상 열이 없는데 계에는 들어간다 — 결재자가 합을 맞춰 보다 틀렸다고 여기지 않게 적는다.
  const unknownNotice = entries.some((e) => figuresOf(e).totalUnknown > 0)
    ? '<p class="foot">계에는 성별 미상 인원이 들어 있어 남·여를 더한 수보다 클 수 있습니다.</p>'
    : '';
  const emptyNotice = entries.length === 0
    ? `<tr><td colspan="${hierarchyCount + 4 + span * 2}" class="empty">이 기간에 실적이 있는 사업이 없습니다.</td></tr>`
    : '';

  const title = buildPrintTitle(scopeLabel, from, to);
  const printedLine = [
    `출력 ${formatDateTime(printedAt)}`,
    printedBy ? `출력자 ${printedBy}` : '',
  ].filter(Boolean).join(' · ');

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(title)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm 8mm 12mm; }
  @page { @bottom-center { content: counter(page) " / " counter(pages); font-size: 9px; color: #555; } }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Malgun Gothic', '맑은 고딕', 'Noto Sans KR', sans-serif;
    font-size: 9px; color: #111; background: #fff;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 8px; }
  h1 { font-size: 20px; font-weight: 800; letter-spacing: 4px; margin-bottom: 8px; }
  .meta { display: grid; grid-template-columns: auto 1fr; column-gap: 8px; row-gap: 2px; font-size: 10.5px; }
  .meta dt { font-weight: 700; }
  .approval { border-collapse: collapse; }
  .approval td, .approval th { border: 1px solid #333; text-align: center; font-size: 9.5px; }
  .approval-head { width: 22px; background: #e8e8e8; line-height: 1.5; padding: 2px; }
  .approval-title { min-width: 60px; height: 20px; background: #f5f5f5; font-weight: 600; padding: 0 6px; }
  .approval-sign { height: 48px; }
  table.stats { width: 100%; border-collapse: collapse; }
  table.stats th, table.stats td { border: 1px solid #555; padding: 3px 4px; vertical-align: middle; }
  table.stats thead { display: table-header-group; }
  table.stats thead th { background: #e8e8e8; font-weight: 700; text-align: center; white-space: nowrap; }
  table.stats thead th.unique { background: #fbf3dc; }
  table.stats thead th.visit { background: #e3edf9; }
  table.stats tr { break-inside: avoid; page-break-inside: avoid; }
  td.label { text-align: left; word-break: keep-all; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td.strong { font-weight: 700; }
  tr.subtotal td { background: #f0f0f0; font-weight: 700; border-top: 1.5px solid #333; }
  td.empty { text-align: center; padding: 16px; color: #555; }
  .foot { margin-top: 6px; font-size: 9px; color: #555; text-align: right; }
  /* 화면 미리보기도 종이 폭(A4 가로 297mm − 좌우 여백 16mm)으로 고정한다.
     창 폭에 맞춰 줄이면 줄바꿈하지 않는 숫자 열이 흰 종이 밖으로 넘치고,
     이름 칸만 눌려 세 줄로 접혀 인쇄물과 다른 모양이 보였다. 창이 좁으면 가로로 스크롤한다. */
  @media screen {
    body { padding: 24px; background: #eee; width: max-content; min-width: 100%; }
    .sheet { box-sizing: content-box; width: 281mm; padding: 10mm; margin: 0 auto; background: #fff; box-shadow: 0 2px 8px rgba(0,0,0,.15); }
  }
</style>
</head>
<body>
<div class="sheet">
  <div class="head">
    <div>
      <h1>사업 실적 보고</h1>
      <dl class="meta">
        <dt>기관</dt><dd>${escapeHtml(orgName || '-')}</dd>
        <dt>사업</dt><dd>${escapeHtml(scopeLabel || '전체 사업')}</dd>
        <dt>기간</dt><dd>${escapeHtml(from)} ~ ${escapeHtml(to)}</dd>
        <dt>집계 기준</dt><dd>${escapeHtml(levelLabel)}</dd>
      </dl>
    </div>
    ${renderApproval(approvalLine)}
  </div>
  <table class="stats">
    <thead>
      <tr>
        ${headerCols.map((c) => `<th rowspan="2">${escapeHtml(c)}</th>`).join('')}
        <th rowspan="2">횟수</th>
        <th colspan="${span}" class="unique">실인원</th>
        <th colspan="${span}" class="visit">연인원</th>
        <th rowspan="2">단체</th>
        <th rowspan="2">직원</th>
        <th rowspan="2">달성률</th>
      </tr>
      <tr>
        ${paidLabels.map((l) => `<th class="unique">${l}</th>`).join('')}
        ${paidLabels.map((l) => `<th class="visit">${l}</th>`).join('')}
      </tr>
    </thead>
    <tbody>${bodyRows}${emptyNotice}</tbody>
  </table>
  ${unknownNotice}
  <p class="foot">${escapeHtml(printedLine)}</p>
</div>
</body>
</html>`;
}

/**
 * 결재용 출력물을 새 창에 띄우고 인쇄 대화상자를 연다.
 * 팝업이 막히면 false를 돌려주고 onError로 알린다.
 */
export function printCategoryStatsReport(
  opts: CategoryStatsPrintOptions,
  { onError }: { onError?: (msg: string) => void } = {},
): boolean {
  const html = buildCategoryStatsPrintHtml(opts);
  const win = window.open('', '_blank', 'width=1150,height=820');
  if (!win) {
    onError?.('팝업이 차단되어 출력 창을 열지 못했습니다. 이 사이트의 팝업을 허용한 뒤 다시 눌러 주세요.');
    return false;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  // 글꼴·표가 그려진 뒤에 인쇄 대화상자를 연다.
  const doPrint = () => setTimeout(() => { win.focus(); win.print(); }, 300);
  if (win.document.readyState === 'complete') doPrint();
  else win.addEventListener('load', doPrint, { once: true });
  return true;
}
