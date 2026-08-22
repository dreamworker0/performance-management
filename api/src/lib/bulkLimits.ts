/**
 * 일괄 처리 행 수 상한.
 *
 * 배경: 프론트 업로드 훅과 백엔드 일괄 서비스 어디에도 행 수 제한이 없었다. 큰 엑셀을 올리면
 *  - express.json 크기 제한에 먼저 걸려 정체불명의 실패로 끝나거나,
 *  - 인터랙티브 트랜잭션 기본 타임아웃(5초)을 넘겨 P2028로 끊겼다.
 * 둘 다 사용자에게는 "왜 안 되는지 알 수 없는 오류"로 보였다.
 *
 * 상한을 명시적으로 두고, 넘으면 다음 행동을 알려주는 메시지로 거절한다.
 */

/** 한 번에 처리할 수 있는 최대 행 수. 엑셀 한 시트 분량의 실무 상한을 감당하는 값. */
export const MAX_BULK_ROWS = 2000;

/**
 * 행 수가 상한을 넘으면 400으로 거절한다.
 *
 * @param count 요청에 담긴 행 수
 * @param label 사용자에게 보여줄 대상 이름 (예: '실적', '이용자', '사업')
 */
export function assertBulkRowLimit(count: number, label: string): void {
  if (count <= MAX_BULK_ROWS) return;
  throw Object.assign(
    new Error(
      `한 번에 등록할 수 있는 ${label}은 ${MAX_BULK_ROWS.toLocaleString('ko-KR')}건까지입니다. ` +
        `현재 ${count.toLocaleString('ko-KR')}건이라 파일을 나눠서 올려주세요.`,
    ),
    { status: 400 },
  );
}

/**
 * 대량 트랜잭션 옵션.
 *
 * Prisma 인터랙티브 트랜잭션의 기본 타임아웃은 5초라, 상한(2,000행)에 가까운 일괄 처리가
 * 정상 동작 중에도 P2028로 끊겼다. 상한이 있는 작업이므로 넉넉히 잡아 둔다.
 */
export const BULK_TX_OPTIONS = {
  timeout: 60_000,
  maxWait: 10_000,
} as const;

/**
 * createMany에 넘길 배열을 청크로 나눈다.
 * 한 번에 수천 행을 단일 INSERT로 보내면 파라미터 수가 커져 드라이버·DB 양쪽에서 불리하다.
 */
export function chunk<T>(rows: T[], size = 500): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) {
    out.push(rows.slice(i, i + size));
  }
  return out;
}
