import type { BulkPreviewResult } from '../../lib/api/clients';

/**
 * 붙여넣기 일괄 등록의 중복 판정 — **이름 + 생년월일**이 기준이다.
 *
 * 신규 등록(ClientCreateModal)이 같은 기준으로 경고한다. 일괄 등록은 이 확인 없이 바로
 * 저장해서 중복이 그대로 쌓였다(2026-10 현장 제보).
 *
 * - 기존 이용자와의 비교는 서버 미리보기(/clients/bulk/preview) 결과를 쓴다.
 *   미리보기는 이름·연락처만 같은 경우도 후보로 주지만, 신규 등록과 기준을 맞추려고
 *   생년월일까지 같은 것만 중복으로 본다.
 * - 표 안의 중복은 여기서 센다. 처음 나온 행은 살리고 두 번째부터 중복으로 표시한다.
 *
 * 반환: payload 인덱스 → 사유 문구.
 */
export function findBulkRegisterDuplicates(
  rows: Array<{ name: string; birthDate: string | null; rowNo: number }>,
  preview: BulkPreviewResult,
): Map<number, string> {
  const result = new Map<number, string>();

  for (const p of preview.rows) {
    const row = rows[p.index];
    const m = p.dbMatch;
    if (!row || !m || !row.birthDate || m.birthDate !== row.birthDate) continue;
    const state = m.status === 'closed' ? '종결' : '활성';
    result.set(p.index, `이미 등록된 이용자 ${m.name} (${m.clientNumber}, ${state})와 이름·생년월일이 같습니다`);
  }

  const firstRowNoByKey = new Map<string, number>();
  rows.forEach((row, index) => {
    if (!row.birthDate) return;
    // 서버 nameKey와 같은 규칙 — 조합형·공백·제로폭 문자 차이를 무시한다.
    const key = `${row.name.normalize('NFC').replace(/[\s\u200B-\u200D\uFEFF]/g, '')}|${row.birthDate}`;
    const first = firstRowNoByKey.get(key);
    if (first === undefined) {
      firstRowNoByKey.set(key, row.rowNo);
      return;
    }
    if (!result.has(index)) result.set(index, `표의 ${first}행과 이름·생년월일이 같습니다`);
  });

  return result;
}
