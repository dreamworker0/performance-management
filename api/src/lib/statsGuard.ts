/**
 * 통계 조회 규모 가드.
 *
 * 통계 서비스는 기간 내 실적을 전부 메모리로 가져와 JS에서 집계한다(실인원 Set 계산 등).
 * 로직은 정확하지만 상한이 없어, 데이터가 늘어나면 어느 시점부터 Cloud Run 인스턴스의
 * 메모리·CPU를 그대로 먹는다. "언제 넘어지는지 아무도 모르는" 상태를 없애기 위해
 * 집계 전에 건수를 먼저 세고, 임계값을 넘으면 사용자에게 범위를 좁히라고 안내한다.
 *
 * 근본 해결은 COUNT(DISTINCT)·GROUP BY로 집계를 SQL에 내려보내는 것이다. 그 작업은
 * 실인원·성별·유무료 집계라는 정산 산출물의 정확성을 건드리므로, 동등성을 증명하는
 * 통합 테스트(__tests__/integration/)를 갖춘 뒤에 하는 것이 안전하다.
 * 이 가드는 그때까지의 안전판이다.
 */
import { prisma } from './prisma.js';

/**
 * 한 번의 통계 조회가 메모리로 올릴 수 있는 최대 실적 건수.
 *
 * 중간 규모 복지관의 연 단위 실적(사업 50 × 회차 200 × 참여 20 ≈ 20만)을 감안해,
 * 정상 사용은 통과하고 비정상 규모만 걸리도록 잡았다.
 */
export const MAX_STATS_RECORDS = 300_000;

/**
 * CSV 내보내기 한 번이 만들 수 있는 최대 행 수.
 *
 * 집계와 달리 내보내기는 행마다 관계 5개(category·client·participant·partner·createdBy)를
 * 함께 싣고 문자열 CSV까지 메모리에 쌓으므로 훨씬 이르게 무너진다. 그래서 집계 상한과
 * 따로 잡는다. 연 단위 내보내기가 정상 통과하는 선이다.
 */
export const MAX_EXPORT_RECORDS = 50_000;

/**
 * 집계 대상 건수가 임계값을 넘으면 400으로 거절한다.
 *
 * @param where 집계에 쓸 prisma where (findMany에 넘기는 것과 동일해야 의미가 있다)
 * @param max 임계값. 생략 시 집계 기준(MAX_STATS_RECORDS)
 */
export async function assertStatsScope(
  where: Record<string, unknown>,
  max: number = MAX_STATS_RECORDS,
): Promise<void> {
  const count = await prisma.performanceRecord.count({ where: where as never });
  if (count <= max) return;
  throw Object.assign(
    new Error(
      `조회 범위의 실적이 ${count.toLocaleString('ko-KR')}건이라 한 번에 집계할 수 없습니다. ` +
        `기간을 나누거나 사업을 선택해서 다시 조회해주세요.`,
    ),
    { status: 400 },
  );
}
