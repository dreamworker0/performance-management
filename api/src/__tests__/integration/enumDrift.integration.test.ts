/**
 * 스키마의 enum 과 "마이그레이션을 처음부터 적용한 DB"의 enum 이 같은가.
 *
 * 2026-09-25 야간 E2E 가 빈 DB 에 이력을 적용하고 시드를 돌리자마자 22P02 로 죽었다.
 * schema.prisma 의 UserRole 에는 nutritionist 가 있는데, 그 값을 더하는 마이그레이션이
 * 이력에 없었다(운영 DB 에는 이력 밖에서 들어가 있어 아무도 몰랐다). 20260925000000 으로 보정했다.
 *
 * 같은 종류의 어긋남을 모든 enum 에 대해 막는다. CI 의 api 잡은 빈 postgres:16 에
 * `prisma migrate deploy` 를 먼저 하므로, 여기서 pg_enum 을 읽으면 곧 "이력만으로 만든 DB"다.
 *
 * TEST_DATABASE_URL 미설정 시 skip.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKIP_DB_TESTS, makeTestPrisma } from './setup.js';

type Prisma = Awaited<ReturnType<typeof makeTestPrisma>>;

const SCHEMA_PATH = resolve(fileURLToPath(new URL('../../../prisma/schema.prisma', import.meta.url)));

/** schema.prisma 에서 enum 이름 → 값 목록. */
function schemaEnums(): Map<string, string[]> {
  const src = readFileSync(SCHEMA_PATH, 'utf8');
  const out = new Map<string, string[]>();
  for (const m of src.matchAll(/enum\s+(\w+)\s*\{([^}]*)\}/g)) {
    const values = [...m[2]!.matchAll(/^\s*(\w+)/gm)].map((v) => v[1]!);
    out.set(m[1]!, values);
  }
  return out;
}

describe.skipIf(SKIP_DB_TESTS)('enum 드리프트 — 스키마 = 마이그레이션 이력', () => {
  let prisma: Prisma;

  beforeAll(async () => {
    prisma = await makeTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('스키마의 모든 enum 값이 DB 에 있다', async () => {
    const rows = await prisma.$queryRaw<Array<{ typname: string; enumlabel: string }>>`
      SELECT t.typname, e.enumlabel
      FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      JOIN pg_namespace n ON n.oid = t.typnamespace
      WHERE n.nspname = current_schema()
    `;
    const db = new Map<string, Set<string>>();
    for (const r of rows) {
      if (!db.has(r.typname)) db.set(r.typname, new Set());
      db.get(r.typname)!.add(r.enumlabel);
    }

    const enums = schemaEnums();
    // 스캔이 고장나 0건이 되면 검사가 무력해진다
    expect(enums.size).toBeGreaterThan(5);

    const missing: string[] = [];
    for (const [name, values] of enums) {
      const have = db.get(name);
      if (!have) { missing.push(`${name}: 타입 자체가 없다`); continue; }
      for (const v of values) if (!have.has(v)) missing.push(`${name}.${v}`);
    }
    expect(missing, `마이그레이션 이력에 빠진 enum 값 — 새 마이그레이션으로 ALTER TYPE ... ADD VALUE IF NOT EXISTS 하라:\n${missing.join('\n')}`).toEqual([]);
  });
});
