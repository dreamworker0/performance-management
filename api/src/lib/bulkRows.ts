/**
 * 일괄 요청(rows 배열)의 행 단위 검증.
 *
 * 스키마 전체를 한 번에 parse하면 어느 행이 왜 막혔는지가 ZodError 안에 묻히고,
 * 화면에는 errorHandler가 만든 "입력값이 올바르지 않습니다." 한 줄만 닿는다.
 * 1,600행을 올린 사람에게 그 문장은 아무것도 알려주지 않는다.
 * 그래서 봉투(rows 배열)만 스키마로 보고, 행은 하나씩 safeParse해서
 * "3번째 행 note: ..." 형태로 사유를 만들어 되돌린다.
 *
 * 이용자 일괄 등록(clients)과 실적 일괄 등록(performanceRecords)이 같이 쓴다.
 */
import { z } from 'zod';

/** 메시지에 넣을 사유 개수 — 나머지는 "외 N건"으로 줄인다. */
const MAX_REASONS = 3;

export interface ParseBulkRowsOptions {
  /** 한 요청에 받는 행 수 상한. 프론트는 이 값 이하로 잘라 보낸다. */
  max: number;
}

/**
 * 봉투에 실린 청크 오프셋. 서비스가 행 번호를 전체 기준으로 세는 데 쓴다.
 * 예전 프론트는 보내지 않으므로 없으면 0이다(= 청크를 나누지 않은 요청).
 */
export function readRowOffset(body: unknown): number {
  const parsed = z.object({ rowOffset: z.number().int().min(0).optional() }).safeParse(body);
  return parsed.success ? (parsed.data.rowOffset ?? 0) : 0;
}

export function parseBulkRows<S extends z.ZodType<unknown>>(
  schema: S,
  body: unknown,
  { max }: ParseBulkRowsOptions,
): z.infer<S>[] {
  // rowOffset: 큰 파일은 프론트가 잘라 보내므로 청크 안의 번호(1..max)로는
  // 사용자가 엑셀에서 그 행을 찾지 못한다. 앞선 청크의 행 수를 받아 전체 기준으로 센다.
  const envelope = z.object({
    rows: z.array(z.unknown()).min(1).max(max),
    rowOffset: z.number().int().min(0).optional(),
  });
  const { rows, rowOffset = 0 } = envelope.parse(body);
  const parsed: z.infer<S>[] = [];
  const reasons: string[] = [];

  rows.forEach((raw, i) => {
    const result = schema.safeParse(raw);
    if (result.success) {
      parsed.push(result.data as z.infer<S>);
      return;
    }
    const issue = result.error.issues[0];
    const field = issue?.path.join('.') || '값';
    reasons.push(
      `${rowOffset + i + 1}번째 행 ${field}: ${issue?.message ?? '형식이 올바르지 않습니다.'}`,
    );
  });

  if (reasons.length > 0) {
    const rest = reasons.length > MAX_REASONS ? ` 외 ${reasons.length - MAX_REASONS}건` : '';
    throw Object.assign(
      new Error(`입력값이 올바르지 않습니다. ${reasons.slice(0, MAX_REASONS).join(' / ')}${rest}`),
      { status: 400 },
    );
  }
  return parsed;
}
