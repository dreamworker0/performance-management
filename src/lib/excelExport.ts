import type { PerformanceRecord } from '../types/performance';
import { RECORD_TYPE_LABEL } from '../types/performance';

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

      if (rec.recordType === 'INDIVIDUAL' || rec.recordType === 'ATTENDANCE') {
        targetName = rec.client?.name || '-';
        targetCode = rec.client?.clientNumber || '-';
        detail = rec.isPaid ? '유료' : '무료';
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
        const sum = freeMale + freeFemale + paidMale + paidFemale;
        headCount = sum || rec.headCount || 0;
        detail = `무료(남 ${freeMale}/여 ${freeFemale}), 유료(남 ${paidMale}/여 ${paidFemale})`;
      }

      return {
        '일자': rec.date || '',
        '사업분류': rec.category?.path || rec.category?.name || '',
        '사업명': rec.category?.name || '',
        '실적유형': RECORD_TYPE_LABEL[rec.recordType] || rec.recordType,
        '회차': rec.session || 1,
        '대상자': targetName,
        '대상자번호': targetCode,
        '상세정보': detail,
        '참가인원(명)': headCount,
        '메모': rec.note || '',
        '등록자': rec.createdBy?.name || '',
      };
    });

    // 4단계: 워크시트 생성 + 열 너비 설정
    const ws = XLSX.utils.json_to_sheet(rows);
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
      { wch: 25 }, // 메모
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
