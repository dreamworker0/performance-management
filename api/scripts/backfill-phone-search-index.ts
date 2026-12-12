/**
 * 이용자 연락처 검색 표식(phoneHash·phoneLast4Hash) 채우기 — 한 번 실행 또는 키 회전 뒤 재실행.
 *
 * 마이그레이션 20261212130000_add_client_phone_search_index 로 칸만 생기고 기존 행은 비어 있다.
 * 새로 저장되는 연락처는 Prisma 확장이 표식을 함께 채우지만(lib/pii.ts), 이미 있던 행은
 * 이 스크립트로 채워야 연락처로 검색된다. 키를 회전했다면 재암호화 배치 뒤에 다시 돌린다.
 *
 * 사용법:
 *   cd api
 *   DATABASE_URL=... PII_ENCRYPTION_KEY=... npx tsx scripts/backfill-phone-search-index.ts [--dry-run]
 *
 * - 연락처 원문은 화면에 찍지 않는다. 건수만 보고한다.
 * - 표식이 이미 맞는 행은 건드리지 않으므로 여러 번 돌려도 된다.
 */
import { PrismaClient } from '@prisma/client';
import { decryptPII, isEncryptedPII } from '../src/lib/pii.js';
import { computePhoneSearchHashes } from '../src/lib/phoneSearchIndex.js';

const DRY_RUN = process.argv.includes('--dry-run');
const BATCH_SIZE = 200;

async function main(): Promise<void> {
  if (!process.env.PII_ENCRYPTION_KEY) {
    throw new Error('PII_ENCRYPTION_KEY가 필요합니다 — 없으면 개발용 키로 표식이 만들어져 운영 검색이 맞지 않습니다.');
  }

  // 확장(투명 암·복호화·표식 채우기)을 우회해 원본을 읽고 표식만 직접 쓴다.
  const prisma = new PrismaClient();

  let processed = 0;
  let updated = 0;
  let undecryptable = 0;
  let cursor: string | undefined;

  for (;;) {
    const rows = await prisma.clientProfile.findMany({
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor: { clientId: cursor } } : {}),
      orderBy: { clientId: 'asc' },
      select: { clientId: true, phone: true, phoneHash: true, phoneLast4Hash: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]!.clientId;

    for (const row of rows) {
      processed++;
      let plain: string | null = row.phone;
      if (isEncryptedPII(row.phone)) {
        plain = decryptPII(row.phone);
        if (plain === null) {
          undecryptable++;
          console.warn(`[표식 채우기] 복호화 불가 — clientId=${row.clientId} (건너뜀)`);
          continue;
        }
      }
      const next = computePhoneSearchHashes(plain);
      if (next.phoneHash === row.phoneHash && next.phoneLast4Hash === row.phoneLast4Hash) continue;
      updated++;
      if (DRY_RUN) continue;
      await prisma.clientProfile.update({ where: { clientId: row.clientId }, data: next });
    }

    console.log(`[표식 채우기] 진행 ${processed}건 (갱신 ${updated}, 복호화 불가 ${undecryptable})`);
  }

  console.log(
    `[표식 채우기] ${DRY_RUN ? '(dry-run) ' : ''}완료 — 조회 ${processed}건, 갱신 ${updated}건, 복호화 불가 ${undecryptable}건`,
  );
  if (undecryptable > 0) process.exitCode = 1;
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('[표식 채우기] 실패:', err);
  process.exit(1);
});
