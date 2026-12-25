import type { PerformanceRecord } from '../types/performance';
import { aggregateCounts } from './aggregateCounts';
import { RECORD_TYPE_LABEL, readStaffEdu } from '../types/performance';
import type { CategoryStatRow, CategoryRosterRow, CategoryRosterPartnerRow } from './api/statistics';
import { GENDER_LABEL } from '../types/client';
import { hasUnset, unsetVisits, type UnsetFigures } from './paidUnset';


/**
 * 날짜 객체 또는 ISO 문자열을 YYYY-MM-DD 형식으로 안전하게 포맷합니다.
 */
function formatDate(dateInput: string | Date | undefined | null): string {
  if (!dateInput) return '';
  try {
    const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
    if (isNaN(d.getTime())) return String(dateInput);
    return d.toISOString().slice(0, 10);
  } catch {
    return String(dateInput);
  }
}

/**
 * 실적 기록 데이터를 엑셀(.xlsx) 파일로 변환하여 다운로드합니다.
 */
export async function downloadPerformanceExcel(
  records: PerformanceRecord[],
  filename = '실적내역',
  { onError }: { onError?: (msg: string) => void } = {},
): Promise<boolean> {
  // 1단계: 빈 데이터 체크
  if (!records || records.length === 0) {
    onError?.('다운로드할 데이터가 없습니다.');
    return false;
  }

  try {
    // 2단계: xlsx 동적 import (번들 최적화)
    const XLSX = await import('xlsx');

    // 3단계: 데이터 변환 (한글 헤더 사용)
    const rows = records.map((rec) => {
      let targetName = '-';
      let targetCode = '-';
      let detail = '-';
      let headCount = 0;
      const edu = rec.recordType === 'STAFF' ? readStaffEdu(rec.extraValues) : { hours: null, topic: null };

      if (rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE') {
        targetName = rec.client?.name || '-';
        targetCode = rec.client?.clientNumber || '-';
        // 미지정을 무료로 적으면 무료로 확정된 실적과 구분되지 않는다(실적 목록·현황판과 같은 구분)
        detail = rec.isPaid === true ? '유료' : rec.isPaid === false ? '무료' : '미지정';
        headCount = 1;
      } else if (rec.recordType === 'STAFF') {
        targetName = rec.participant?.name || '-';
        detail = '-';
        headCount = 1;
      } else if (rec.recordType === 'PARTNER') {
        targetName = rec.partner?.name || '-';
        headCount = rec.headCount || 0;
        detail = `총 ${headCount}명`;
      } else if (rec.recordType === 'AGGREGATE') {
        targetName = '인원·건수 실적';
        const freeMale = rec.freeMaleCount || 0;
        const freeFemale = rec.freeFemaleCount || 0;
        const paidMale = rec.paidMaleCount || 0;
        const paidFemale = rec.paidFemaleCount || 0;
        // 미상은 적은 실적에만 붙인다 — 서버 CSV(api/src/routes/exports.ts)와 같은 규칙이다.
        const freeUnknown = rec.freeUnknownCount ? `/미상 ${rec.freeUnknownCount}` : '';
        const paidUnknown = rec.paidUnknownCount ? `/미상 ${rec.paidUnknownCount}` : '';
        headCount = aggregateCounts(rec).total || rec.headCount || 0;
        detail = `무료(남 ${freeMale}/여 ${freeFemale}${freeUnknown}), 유료(남 ${paidMale}/여 ${paidFemale}${paidUnknown})`;
      }

      return {
        '일자': formatDate(rec.date),
        '사업분류': rec.category?.path || rec.category?.name || '',
        '사업명': rec.category?.name || '',
        '실적유형': RECORD_TYPE_LABEL[rec.recordType] || rec.recordType,
        '회차': rec.session || 1,
        '대상자': targetName,
        '대상자번호': targetCode,
        '상세정보': detail,
        '참가인원(명)': headCount,
        '활동': rec.note || '', // 실적 입력 화면의 칸 이름과 맞춘다
        // 직원교육 시간·구분(2026-12) — 시간은 숫자로 넣어야 엑셀에서 바로 합계가 된다.
        '교육시간': edu.hours ?? '',
        '교육구분': edu.topic ?? '',
        '등록자': rec.createdBy?.name || '',
      };
    });

    // 4단계: 워크시트 생성 + 열 너비 설정
    const ws = XLSX.utils.json_to_sheet(rows, {
      header: [
        '일자',
        '사업분류',
        '사업명',
        '실적유형',
        '회차',
        '대상자',
        '대상자번호',
        '상세정보',
        '참가인원(명)',
        '활동',
        '교육시간',
        '교육구분',
        '등록자',
      ],
    });
    ws['!cols'] = [
      { wch: 12 }, // 일자
      { wch: 35 }, // 사업분류
      { wch: 20 }, // 사업명
      { wch: 12 }, // 실적유형
      { wch: 8 },  // 회차
      { wch: 15 }, // 대상자
      { wch: 12 }, // 대상자번호
      { wch: 25 }, // 상세정보
      { wch: 12 }, // 참가인원(명)
      { wch: 25 }, // 활동
      { wch: 10 }, // 교육시간
      { wch: 14 }, // 교육구분
      { wch: 12 }, // 등록자
    ];

    // 5단계: 워크북 생성 및 다운로드
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '실적내역');
    XLSX.writeFile(wb, `${filename}.xlsx`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '엑셀 생성 중 오류가 발생했습니다.';
    onError?.(msg);
    return false;
  }
}

export interface GroupedRow {
  type: 'row';
  row: CategoryStatRow;
}


export interface SubtotalRow extends UnsetFigures {
  type: 'subtotal';
  label: string;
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
  targetTotalPeople: number | null;
}

export type TableEntry = GroupedRow | SubtotalRow;

/**
 * 통계 대시보드의 "사업 분류별 실적" 테이블 모양 그대로(이중 헤더, 소계, 0건 포함, 병합 반영) 엑셀을 내려받습니다.
 */
export async function downloadCategoryStatsExcel(
  entries: TableEntry[],
  headerCols: string[],
  isLeafLevel: boolean,
  filename = '사업분류별_실적집계표',
  { onError }: { onError?: (msg: string) => void } = {},
): Promise<boolean> {
  if (!entries || entries.length === 0) {
    onError?.('다운로드할 데이터가 없습니다.');
    return false;
  }

  try {
    const XLSX = await import('xlsx');

    const hierarchyColsCount = headerCols.length;
    // 미지정이 있을 때만 '무료여' 뒤에 두 칸을 넣는다(실인원·연인원 각각).
    const showUnset = hasUnset(entries.map((e) => (e.type === 'row' ? e.row : e)));
    const paidLabels = ['유료남', '유료여', '무료남', '무료여', ...(showUnset ? ['미지정남', '미지정여'] : []), '계'];
    const span = paidLabels.length;
    const blanks = Array<string>(span - 1).fill('');

    const excelRows: Array<Array<string | number | null | undefined>> = [];


    // 1행 메인 헤더
    const mainHeader = [
      ...headerCols,
      '횟수',
      '실인원', ...blanks,
      '연인원', ...blanks,
      '단체',
      '직원',
      '달성률',
    ];
    excelRows.push(mainHeader);

    // 2행 서브 헤더
    const subHeader = [
      ...Array(hierarchyColsCount).fill(''),
      '',
      ...paidLabels,
      ...paidLabels,
      '',
      '',
      '',
    ];
    excelRows.push(subHeader);

    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];


    // 1~2행 이중 헤더 기본 병합 설정 (0-indexed)
    for (let i = 0; i < hierarchyColsCount; i++) {
      merges.push({ s: { r: 0, c: i }, e: { r: 1, c: i } });
    }
    merges.push({ s: { r: 0, c: hierarchyColsCount }, e: { r: 1, c: hierarchyColsCount } }); // 횟수
    merges.push({ s: { r: 0, c: hierarchyColsCount + 1 }, e: { r: 0, c: hierarchyColsCount + span } }); // 실인원
    merges.push({ s: { r: 0, c: hierarchyColsCount + span + 1 }, e: { r: 0, c: hierarchyColsCount + span * 2 } }); // 연인원
    merges.push({ s: { r: 0, c: hierarchyColsCount + span * 2 + 1 }, e: { r: 1, c: hierarchyColsCount + span * 2 + 1 } }); // 단체
    merges.push({ s: { r: 0, c: hierarchyColsCount + span * 2 + 2 }, e: { r: 1, c: hierarchyColsCount + span * 2 + 2 } }); // 직원
    merges.push({ s: { r: 0, c: hierarchyColsCount + span * 2 + 3 }, e: { r: 1, c: hierarchyColsCount + span * 2 + 3 } }); // 달성률

    entries.forEach((entry, idx) => {
      const rowIdx = 2 + idx; // 3행은 index 2
      const rowData: Array<string | number | null | undefined> = [];


      if (entry.type === 'row') {
        const r = entry.row;
        const parts = r.path.split('/').filter(Boolean);

        // 계층 분류 셀 채우기
        for (let i = 0; i < hierarchyColsCount; i++) {
          if (isLeafLevel && i === hierarchyColsCount - 1) {
            rowData.push(r.name);
          } else {
            rowData.push(parts[i] || '-');
          }
        }

        const totalAll = r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + unsetVisits(r) + r.totalUnknown + r.partnerHead;
        const tgt = r.target.totalPeople;
        const ratio = tgt && tgt > 0 ? totalAll / tgt : null;
        const pct = ratio !== null ? `${Math.round(ratio * 100)}%` : '-';

        rowData.push(
          r.sessions,
          r.uniquePaidMale,
          r.uniquePaidFemale,
          r.uniqueFreeMale,
          r.uniqueFreeFemale,
          ...(showUnset ? [r.uniqueUnsetMale ?? 0, r.uniqueUnsetFemale ?? 0] : []),
          r.uniqueClientTotal,
          r.totalPaidMale,
          r.totalPaidFemale,
          r.totalFreeMale,
          r.totalFreeFemale,
          ...(showUnset ? [r.totalUnsetMale ?? 0, r.totalUnsetFemale ?? 0] : []),
          r.totalPaidMale + r.totalPaidFemale + r.totalFreeMale + r.totalFreeFemale + unsetVisits(r) + r.totalUnknown,
          r.partnerCount > 0 ? `${r.partnerCount}곳 / ${r.partnerHead}명` : '-',
          r.staffCount > 0 ? `${r.staffSessions}회 / ${r.staffCount}명` : '-',
          pct,
        );
      } else {
        const s = entry;
        // 소계 행 가로 병합 추가
        if (hierarchyColsCount > 1) {
          merges.push({ s: { r: rowIdx, c: 0 }, e: { r: rowIdx, c: hierarchyColsCount - 1 } });
        }

        rowData.push(s.label);
        for (let i = 1; i < hierarchyColsCount; i++) {
          rowData.push(''); // 병합될 빈 셀들
        }

        const totalAll = s.totalPaidMale + s.totalPaidFemale + s.totalFreeMale + s.totalFreeFemale + unsetVisits(s) + s.totalUnknown + s.partnerHead;
        const tgt = s.targetTotalPeople;
        const ratio = tgt && tgt > 0 ? totalAll / tgt : null;
        const pct = ratio !== null ? `${Math.round(ratio * 100)}%` : '-';

        rowData.push(
          s.sessions,
          s.uniquePaidMale,
          s.uniquePaidFemale,
          s.uniqueFreeMale,
          s.uniqueFreeFemale,
          ...(showUnset ? [s.uniqueUnsetMale ?? 0, s.uniqueUnsetFemale ?? 0] : []),
          s.uniqueClientTotal,
          s.totalPaidMale,
          s.totalPaidFemale,
          s.totalFreeMale,
          s.totalFreeFemale,
          ...(showUnset ? [s.totalUnsetMale ?? 0, s.totalUnsetFemale ?? 0] : []),
          s.totalPaidMale + s.totalPaidFemale + s.totalFreeMale + s.totalFreeFemale + unsetVisits(s) + s.totalUnknown,
          s.partnerCount > 0 ? `${s.partnerCount}곳 / ${s.partnerHead}명` : '-',
          s.staffCount > 0 ? `${s.staffSessions}회 / ${s.staffCount}명` : '-',
          pct,
        );
      }

      excelRows.push(rowData);
    });

    const ws = XLSX.utils.aoa_to_sheet(excelRows);
    ws['!merges'] = merges;
    ws['!cols'] = [
      ...Array(hierarchyColsCount).fill({ wch: 18 }), // 계층 분류 열들
      { wch: 10 }, // 횟수
      ...Array(span).fill({ wch: 10 }), // 실인원 구분들 + 계
      ...Array(span).fill({ wch: 10 }), // 연인원 구분들 + 계
      { wch: 15 }, // 단체
      { wch: 15 }, // 직원
      { wch: 10 }, // 달성률
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '실적집계표');
    XLSX.writeFile(wb, `${filename}.xlsx`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '엑셀 생성 중 오류가 발생했습니다.';
    onError?.(msg);
    return false;
  }
}

export interface AgeTableGroupedRow {
  type: 'row';
  row: UnsetFigures & {
    categoryId: string;
    categoryName: string;
    categoryPath: string;
    ageBand: string;
    uniquePaidMale: number;
    uniquePaidFemale: number;
    uniqueFreeMale: number;
    uniqueFreeFemale: number;
    uniqueTotal: number;
    totalPaidMale: number;
    totalPaidFemale: number;
    totalFreeMale: number;
    totalFreeFemale: number;
    total: number;
  };
}

export interface AgeTableSubtotalRow extends UnsetFigures {
  type: 'subtotal';
  label: string;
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
  total: number;
}

export type AgeTableEntry = AgeTableGroupedRow | AgeTableSubtotalRow;

/**
 * 통계 대시보드의 "나이대별 실적" 테이블 모양 그대로(이중 헤더, 소계, 병합 반영) 엑셀을 내려받습니다.
 */
export async function downloadAgeStatsExcel(
  entries: AgeTableEntry[],
  headerCols: string[],
  isLeafLevel: boolean,
  filename = '나이대별_실적집계표',
  { onError }: { onError?: (msg: string) => void } = {},
): Promise<boolean> {
  if (!entries || entries.length === 0) {
    onError?.('다운로드할 데이터가 없습니다.');
    return false;
  }

  try {
    const XLSX = await import('xlsx');

    const hierarchyColsCount = headerCols.length;
    // 미지정이 있을 때만 '무료여' 뒤에 두 칸을 넣는다(실인원·연인원 각각).
    const showUnset = hasUnset(entries.map((e) => (e.type === 'row' ? e.row : e)));
    const paidLabels = ['유료남', '유료여', '무료남', '무료여', ...(showUnset ? ['미지정남', '미지정여'] : []), '계'];
    const span = paidLabels.length;
    const blanks = Array<string>(span - 1).fill('');

    const excelRows: Array<Array<string | number | null | undefined>> = [];

    // 1행 메인 헤더
    const mainHeader = [
      ...headerCols,
      '나이대',
      '실인원', ...blanks,
      '연인원', ...blanks,
    ];
    excelRows.push(mainHeader);

    // 2행 서브 헤더
    const subHeader = [
      ...Array(hierarchyColsCount).fill(''),
      '',
      ...paidLabels,
      ...paidLabels,
    ];
    excelRows.push(subHeader);

    const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];

    // 1~2행 이중 헤더 기본 병합 설정 (0-indexed)
    for (let i = 0; i < hierarchyColsCount; i++) {
      merges.push({ s: { r: 0, c: i }, e: { r: 1, c: i } });
    }
    merges.push({ s: { r: 0, c: hierarchyColsCount }, e: { r: 1, c: hierarchyColsCount } }); // 나이대
    merges.push({ s: { r: 0, c: hierarchyColsCount + 1 }, e: { r: 0, c: hierarchyColsCount + span } }); // 실인원
    merges.push({ s: { r: 0, c: hierarchyColsCount + span + 1 }, e: { r: 0, c: hierarchyColsCount + span * 2 } }); // 연인원

    entries.forEach((entry, idx) => {
      const rowIdx = 2 + idx; // 3행은 index 2
      const rowData: Array<string | number | null | undefined> = [];

      if (entry.type === 'row') {
        const r = entry.row;
        const parts = r.categoryPath.split('/').filter(Boolean);

        // 계층 분류 셀 채우기
        for (let i = 0; i < hierarchyColsCount; i++) {
          if (isLeafLevel && i === hierarchyColsCount - 1) {
            rowData.push(r.categoryName);
          } else {
            rowData.push(parts[i] || '-');
          }
        }

        rowData.push(
          r.ageBand,
          r.uniquePaidMale,
          r.uniquePaidFemale,
          r.uniqueFreeMale,
          r.uniqueFreeFemale,
          ...(showUnset ? [r.uniqueUnsetMale ?? 0, r.uniqueUnsetFemale ?? 0] : []),
          r.uniqueTotal,
          r.totalPaidMale,
          r.totalPaidFemale,
          r.totalFreeMale,
          r.totalFreeFemale,
          ...(showUnset ? [r.totalUnsetMale ?? 0, r.totalUnsetFemale ?? 0] : []),
          r.total,
        );
      } else {
        const s = entry;
        // 소계 행 가로 병합 추가 (계층분류 컬럼들과 나이대 컬럼을 통째로 병합)
        merges.push({ s: { r: rowIdx, c: 0 }, e: { r: rowIdx, c: hierarchyColsCount } });

        rowData.push(s.label);
        for (let i = 1; i <= hierarchyColsCount; i++) {
          rowData.push(''); // 병합될 빈 셀들
        }

        rowData.push(
          s.uniquePaidMale,
          s.uniquePaidFemale,
          s.uniqueFreeMale,
          s.uniqueFreeFemale,
          ...(showUnset ? [s.uniqueUnsetMale ?? 0, s.uniqueUnsetFemale ?? 0] : []),
          s.uniqueClientTotal, // uniqueTotal
          s.totalPaidMale,
          s.totalPaidFemale,
          s.totalFreeMale,
          s.totalFreeFemale,
          ...(showUnset ? [s.totalUnsetMale ?? 0, s.totalUnsetFemale ?? 0] : []),
          s.total,
        );
      }

      excelRows.push(rowData);
    });

    const ws = XLSX.utils.aoa_to_sheet(excelRows);
    ws['!merges'] = merges;
    ws['!cols'] = [
      ...Array(hierarchyColsCount).fill({ wch: 18 }), // 계층 분류 열들
      { wch: 12 }, // 나이대
      ...Array(span).fill({ wch: 10 }), // 실인원 구분들 + 계
      ...Array(span).fill({ wch: 10 }), // 연인원 구분들 + 계
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '나이대별_실적');
    XLSX.writeFile(wb, `${filename}.xlsx`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '엑셀 생성 중 오류가 발생했습니다.';
    onError?.(msg);
    return false;
  }
}

/**
 * 사업별 참여자 명단을 엑셀로 내려받는다.
 *
 * 집계표가 아니라 사람 목록이다 — 한 줄에 한 사람, 구청 보고서나 사업 평가에
 * 그대로 붙일 수 있는 모양으로 낸다. 이름·이용자번호가 담기므로 이 함수를 부르는
 * 화면은 먼저 사유를 받아 서버에 넘긴다(감사 로그에 남는다).
 */
export async function downloadCategoryRosterExcel(
  rows: CategoryRosterRow[],
  meta: {
    categoryLabel: string;
    from: string;
    to: string;
    unnamedRecords: number;
    /** 참여 단체 — "참여 단체" 시트에 단체마다 한 줄로 담는다. */
    partnerRows?: CategoryRosterPartnerRow[];
  },
  filename = '사업별_참여자명단',
  { onError }: { onError?: (msg: string) => void } = {},
): Promise<boolean> {
  const partners = meta.partnerRows ?? [];
  if ((!rows || rows.length === 0) && partners.length === 0) {
    onError?.('내려받을 명단이 없습니다.');
    return false;
  }

  try {
    const XLSX = await import('xlsx');

    const body = rows.map((r, i) => ({
      번호: i + 1,
      이름: r.name,
      이용자번호: r.clientNumber || '',
      성별: r.gender ? (GENDER_LABEL[r.gender as keyof typeof GENDER_LABEL] ?? '') : '',
      생년월일: r.birthDate || '',
      나이: r.age ?? '',
      연락처: r.phone || '',
      '참여 횟수': r.visits,
      '첫 참여일': r.firstDate,
      '마지막 참여일': r.lastDate,
      '참여 사업': r.categoryNames.join(', '),
    }));

    const ws = XLSX.utils.json_to_sheet(body, { origin: 'A4' });

    // 머리글 — 어느 사업, 어느 기간의 명단인지가 파일 안에도 남아야 한다.
    // 파일명만으로는 인쇄하거나 옮겨 붙이면 사라진다.
    XLSX.utils.sheet_add_aoa(
      ws,
      [
        [`${meta.categoryLabel} 참여자 명단`],
        [
          `기간 ${meta.from} ~ ${meta.to}`,
          // 단체는 1곳을 실인원 1로, 참여 인원은 연인원으로 센다(통계 화면과 같은 규칙).
          `실인원 ${rows.length + partners.length}명`,
          `연인원 ${rows.reduce((sum, r) => sum + r.visits, 0) + partners.reduce((sum, p) => sum + p.headCount, 0)}명`,
          partners.length > 0 ? `(이용자 ${rows.length}명 · 단체 ${partners.length}곳)` : '',
          meta.unnamedRecords > 0
            ? `※ 집계·직원 실적 ${meta.unnamedRecords}건은 사람이 특정되지 않아 제외`
            : '',
        ].filter(Boolean),
      ],
      { origin: 'A1' },
    );

    ws['!cols'] = [
      { wch: 6 },  // 번호
      { wch: 14 }, // 이름
      { wch: 14 }, // 이용자번호
      { wch: 6 },  // 성별
      { wch: 12 }, // 생년월일
      { wch: 6 },  // 나이
      { wch: 15 }, // 연락처
      { wch: 10 }, // 참여 횟수
      { wch: 12 }, // 첫 참여일
      { wch: 12 }, // 마지막 참여일
      { wch: 40 }, // 참여 사업
    ];

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '참여자명단');

    if (partners.length > 0) {
      const partnerWs = XLSX.utils.json_to_sheet(
        partners.map((p, i) => ({
          번호: i + 1,
          단체명: p.name,
          단체유형: p.partnerType || '',
          '참여 횟수': p.visits,
          '참여 인원': p.headCount,
          '첫 참여일': p.firstDate,
          '마지막 참여일': p.lastDate,
          '참여 사업': p.categoryNames.join(', '),
        })),
      );
      partnerWs['!cols'] = [
        { wch: 6 }, { wch: 18 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 12 }, { wch: 12 }, { wch: 40 },
      ];
      XLSX.utils.book_append_sheet(wb, partnerWs, '참여 단체');
    }

    XLSX.writeFile(wb, `${filename}.xlsx`);
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '엑셀 생성 중 오류가 발생했습니다.';
    onError?.(msg);
    return false;
  }
}
