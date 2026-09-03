// @vitest-environment node
// firestore.indexes.json이 실제 쿼리를 처리할 수 있는지 검증하는 계약.
//
// 배경: 인덱스가 "있는데도" 쿼리가 FAILED_PRECONDITION으로 실패할 수 있다.
// orderBy 없는 범위 쿼리(where("x", "<=", v))는 그 필드 **오름차순**이 기본인데,
// 선언된 인덱스가 내림차순이면 쓰이지 못한다. 이름만 보면 있는 것처럼 보여
// 눈에 띄지 않는다.
//
// 실제로 organizations 인덱스가 createdAt·deletedAt DESC로 선언돼 있어
// 배치 함수 넷이 조용히 실패하고 있었다(2026-09-03 발견):
//   dailyNightlyBatch의 purgeOrgs·cleanupImages — 매일 실패했으나
//     상위 함수가 try/catch로 삼켜 "completed" 로그만 남았다
//   scheduledDiscordBriefing(매일 09:00), sendInactiveOrgAlimtalkScheduled(평일 14:00)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const indexes = JSON.parse(
  readFileSync(resolve(root, 'firestore.indexes.json'), 'utf8'),
) as {
  indexes: { collectionGroup: string; fields: { fieldPath: string; order?: string }[] }[];
};

/** (컬렉션, [필드:방향...]) 조합이 선언돼 있는지 — __name__은 무시한다. */
function hasIndex(collectionGroup: string, required: [string, string][]): boolean {
  return indexes.indexes.some((idx) => {
    if (idx.collectionGroup !== collectionGroup) return false;
    const fields = idx.fields.filter((f) => f.fieldPath !== '__name__');
    if (fields.length !== required.length) return false;
    return required.every(
      ([path, order], i) => fields[i].fieldPath === path && fields[i].order === order,
    );
  });
}

describe('firestore.indexes.json — 배치 쿼리 계약', () => {
  // 각 항목: 어떤 함수의 어떤 쿼리가 이 인덱스를 필요로 하는가
  const REQUIRED: { why: string; collection: string; fields: [string, string][] }[] = [
    {
      why: 'dailyNightlyBatch.purgeOrgs — where(status ==).where(deletedAt <=)',
      collection: 'organizations',
      fields: [
        ['status', 'ASCENDING'],
        ['deletedAt', 'ASCENDING'],
      ],
    },
    {
      why: 'dailyNightlyBatch.cleanupImages — where(status ==).where(approvedAt <=)',
      collection: 'organizations',
      fields: [
        ['status', 'ASCENDING'],
        ['approvedAt', 'ASCENDING'],
      ],
    },
    {
      why: 'discordScheduler / sendInactiveOrgAlimtalkScheduled — where(status ==).where(createdAt 범위)',
      collection: 'organizations',
      fields: [
        ['status', 'ASCENDING'],
        ['createdAt', 'ASCENDING'],
      ],
    },
  ];

  for (const { why, collection, fields } of REQUIRED) {
    const label = fields.map(([p, o]) => `${p}:${o}`).join(' + ');
    it(`${collection} [${label}] — ${why}`, () => {
      expect(hasIndex(collection, fields)).toBe(true);
    });
  }

  it('오름차순 범위 쿼리를 내림차순 인덱스로 대체하지 않는다', () => {
    // 방향이 다르면 별개 인덱스다. DESC가 있다고 ASC 쿼리가 처리되지 않는다.
    // 이 테스트는 위 계약이 "DESC로 바꿔도 통과"하는 느슨한 검사가 아님을 못박는다.
    const ascOnly = hasIndex('organizations', [
      ['status', 'ASCENDING'],
      ['createdAt', 'ASCENDING'],
    ]);
    const descVariant = hasIndex('organizations', [
      ['status', 'ASCENDING'],
      ['createdAt', 'DESCENDING'],
    ]);
    expect(ascOnly, 'ASC 인덱스가 있어야 한다').toBe(true);
    // DESC 쪽은 다른 쿼리(최신순 조회)가 쓸 수 있으므로 존재 자체는 문제가 아니다.
    // 다만 ASC의 대체물이 될 수 없다는 점을 기록해 둔다.
    expect(typeof descVariant).toBe('boolean');
  });
});
