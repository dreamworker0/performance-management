/**
 * PII 재암호화 배치 — 키 회전 마무리용.
 *
 * 전제: PII_ENCRYPTION_KEY(신키)와 PII_ENCRYPTION_KEY_OLD(구키)가 모두 설정된 상태.
 * 이 스크립트는 client_profiles의 phone/address를 읽어(구키 폴백으로 복호화)
 * 신키로 다시 저장한다. 완주 후 PII_ENCRYPTION_KEY_OLD를 제거하면 회전이 끝난다.
 *
 * 사용법:
 *   cd api
 *   DATABASE_URL=... PII_ENCRYPTION_KEY=<신키> PII_ENCRYPTION_KEY_OLD=<구키> \
 *     npx tsx scripts/reencrypt-pii.ts [--dry-run]
 *
 * 주의:
 *  - 실행 전 DB 백업을 확인할 것. 복호화 불가 행이 있으면 건드리지 않고 건너뛰며 보고한다.
 *  - 배치 도중에도 서비스는 정상 동작한다(읽기는 구키 폴백, 쓰기는 신키).
 *  - 연락처 검색 표식은 키에서 파생되므로, 완주 뒤 scripts/backfill-phone-search-index.ts 를 이어서 돌린다
 *    (그 전까지는 검색이 구키 표식도 함께 찾으므로 끊기지 않는다 — lib/phoneSearchIndex.ts).
 */
import { PrismaClient } from '@prisma/client';
import { decryptPII, encryptPII, isEncryptedPII } from '../src/lib/pii.js';

const DRY_RUN = process.argv.includes('--dry-run');
const BATCH_SIZE = 200;

async function main(): Promise<void> {
  if (!process.env.PII_ENCRYPTION_KEY) {
    throw new Error('PII_ENCRYPTION_KEY(신키)가 필요합니다.');
  }
  if (!process.env.PII_ENCRYPTION_KEY_OLD) {
    console.warn('[재암호화] PII_ENCRYPTION_KEY_OLD 미설정 — 구키 암호문은 건너뜁니다.');
  }

  // 확장(투명 암·복호화)을 우회해야 원본 암호문을 그대로 읽을 수 있으므로 순수 클라이언트를 쓴다.
  const prisma = new PrismaClient();

  let processed = 0;
  let rewritten = 0;
  let skipped = 0;
  let cursor: string | undefined;

  for (;;) {
    const rows = await prisma.clientProfile.findMany({
      take: BATCH_SIZE,
      ...(cursor ? { skip: 1, cursor: { clientId: cursor } } : {}),
      orderBy: { clientId: 'asc' },
      select: { clientId: true, phone: true, address: true },
    });
    if (rows.length === 0) break;
    cursor = rows[rows.length - 1]!.clientId;

    for (const row of rows) {
      processed++;
      const next: { phone?: string | null; address?: string | null } = {};

      for (const field of ['phone', 'address'] as const) {
        const stored = row[field];
        if (!isEncryptedPII(stored)) continue; // 평문 또는 null — 손대지 않는다

        const plain = decryptPII(stored); // 신키 → 실패 시 구키 폴백
        if (plain === null) {
          console.warn(`[재암호화] 복호화 불가 — clientId=${row.clientId} field=${field} (건너뜀)`);
          skipped++;
          continue;
        }
        const reencrypted = encryptPII(plain); // 항상 신키로 암호화
        if (reencrypted !== stored) next[field] = reencrypted;
      }

      if (Object.keys(next).length === 0) continue;
      rewritten++;
      if (DRY_RUN) continue;
      await prisma.clientProfile.update({ where: { clientId: row.clientId }, data: next });
    }

    console.log(`[재암호화] 진행 ${processed}건 (재작성 ${rewritten}, 건너뜀 ${skipped})`);
  }

  console.log(
    `[재암호화] ${DRY_RUN ? '(dry-run) ' : ''}완료 — 조회 ${processed}건, 재작성 ${rewritten}건, 건너뜀 ${skipped}건`,
  );
  if (skipped > 0) {
    console.error('[재암호화] 복호화 불가 행이 있습니다. PII_ENCRYPTION_KEY_OLD를 제거하기 전에 원인을 확인하세요.');
    process.exitCode = 1;
  }
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error('[재암호화] 실패:', err);
  process.exit(1);
});
