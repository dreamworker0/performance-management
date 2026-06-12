// 기존 평문으로 저장된 이용자 연락처·주소를 암호화하는 일회성 백필 스크립트.
// Prisma 확장(lib/prisma.ts)이 쓰기 시 자동 암호화하므로, 평문 행을 찾아 같은 값으로
// update만 해주면 된다. 이미 암호화된 행(enc:v1: 접두사)은 건너뛰어 재실행해도 안전하다.
//
// 실행:
//   cd api
//   npx tsx scripts/encrypt-client-pii.ts --dry-run   # 대상 건수만 확인
//   npx tsx scripts/encrypt-client-pii.ts             # 실제 암호화
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

// api/.env 로드 — PII_ENCRYPTION_KEY, DATABASE_URL (index.ts와 같은 방식, 기존 env 우선)
{
  const here = dirname(fileURLToPath(import.meta.url));
  const envPath = resolve(here, '../.env');
  if (existsSync(envPath)) {
    const text = readFileSync(envPath, 'utf8').replace(/^\uFEFF/, '');
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let value = line.slice(eq + 1).trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

const { prisma } = await import('../src/lib/prisma.js');
const { isEncryptedPII } = await import('../src/lib/pii.js');

const dryRun = process.argv.includes('--dry-run');

async function main() {
  if (!process.env.PII_ENCRYPTION_KEY) {
    console.error('PII_ENCRYPTION_KEY가 설정되지 않았습니다. api/.env 또는 환경변수로 설정 후 실행하세요.');
    console.error('키 생성 예: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"');
    process.exit(1);
  }

  // result 확장이 복호화해버리면 평문/암호문 구분이 안 되므로 raw로 원본을 읽는다
  const rows = await prisma.$queryRaw<Array<{ clientId: string; phone: string | null; address: string | null }>>`
    SELECT "clientId", phone, address
    FROM client_profiles
    WHERE phone IS NOT NULL OR address IS NOT NULL
  `;

  const targets = rows.filter(
    (row) =>
      (row.phone !== null && row.phone !== '' && !isEncryptedPII(row.phone)) ||
      (row.address !== null && row.address !== '' && !isEncryptedPII(row.address)),
  );

  console.log(`전체 프로필(연락처/주소 보유): ${rows.length}건, 암호화 대상(평문): ${targets.length}건`);
  if (dryRun) {
    console.log('--dry-run: 변경 없이 종료합니다.');
    return;
  }
  if (targets.length === 0) {
    console.log('암호화할 평문 데이터가 없습니다.');
    return;
  }

  let done = 0;
  let failed = 0;
  for (const row of targets) {
    const data: Record<string, string> = {};
    if (row.phone !== null && row.phone !== '' && !isEncryptedPII(row.phone)) data.phone = row.phone;
    if (row.address !== null && row.address !== '' && !isEncryptedPII(row.address)) data.address = row.address;
    try {
      // clientProfile.update → query 확장이 자동 암호화
      await prisma.clientProfile.update({ where: { clientId: row.clientId }, data });
      done++;
      if (done % 100 === 0) console.log(`진행: ${done}/${targets.length}`);
    } catch (err) {
      failed++;
      console.error(`실패 clientId=${row.clientId}:`, err instanceof Error ? err.message : err);
    }
  }
  console.log(`완료: ${done}건 암호화, ${failed}건 실패`);

  // 검증 — 평문 잔여 건수 확인
  const remaining = await prisma.$queryRaw<Array<{ count: bigint }>>`
    SELECT COUNT(*)::bigint AS count
    FROM client_profiles
    WHERE (phone IS NOT NULL AND phone <> '' AND phone NOT LIKE 'enc:v1:%')
       OR (address IS NOT NULL AND address <> '' AND address NOT LIKE 'enc:v1:%')
  `;
  console.log(`검증 — 평문 잔여: ${remaining[0]?.count ?? '?'}건`);
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(() => prisma.$disconnect());
