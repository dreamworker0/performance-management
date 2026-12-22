/**
 * 백필: Firestore organizations/{orgId}/customHolidays/* → PG custom_holidays
 * (Firestore 종결 A3 — docs/plans/2026-09-12-firestore-exit-plan.md §2-3)
 *
 * 전국 공휴일(system/holidays)은 옮기지 않는다 — /api/holidays 가 요청 때 공공데이터에서 다시 받는다.
 *
 * 기본은 **dry-run** 이다. 실제로 쓰려면 --apply.
 *   npx tsx scripts/archive/migrate-custom-holidays.ts                          # 전체 dry-run
 *   npx tsx scripts/archive/migrate-custom-holidays.ts --apply                  # 전체 넣기
 *   npx tsx scripts/archive/migrate-custom-holidays.ts --since=<ISO> --apply    # 그 뒤에 만든 것만
 *
 * ⚠️ 운영에 돌릴 때는 셸에서 DATABASE_URL 을 운영 값으로 먼저 설정한다 — api/.env 는 개발 브랜치다.
 *   첫 줄의 "대상 PG" 호스트가 ep-summer-sun-… 인지 확인한다.
 *
 * 순서
 *   ① 마이그레이션(migrate_only) → API 배포(deploy_only) → 전체 백필(--apply). 이 시각을 기록한다
 *   ② 화면 전환 + rules 차단 PR 배포 직후 → --since=<①의 시각> --apply 딱 한 번
 *      기관 휴일은 고치는 기능이 없고 추가·삭제뿐이라 createdAt 으로 거른다. --since 없이 다시 돌리면
 *      ② 이후 PG 에서 지운 휴일이 되살아날 수 있다(Firestore 원본은 정리 전까지 남아 있다).
 *
 * 변환 규칙
 *   - id 는 Firestore 문서 id 를 그대로 쓴다. 이미 있는 id 는 건너뛴다
 *   - 같은 (기관, 날짜)가 여럿이면 가장 늦게 만든 것 하나만 넣고 보고한다. PG 에 같은 (기관, 날짜)가
 *     다른 id 로 이미 있으면(새 화면으로 다시 넣은 경우) PG 쪽을 남긴다
 *   - 기관이 PG 에 없거나 파기됐으면, 날짜 형식이 깨졌으면 넣지 않고 보고한다
 *   - 이름은 50자로 자른다. Firestore 문서는 지우지 않는다
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { PrismaClient } from '@prisma/client';

const APPLY = process.argv.includes('--apply');
const SINCE_ARG = process.argv.find((a) => a.startsWith('--since='))?.slice('--since='.length);
const SINCE = SINCE_ARG ? new Date(SINCE_ARG) : null;
if (SINCE && Number.isNaN(SINCE.getTime())) {
  console.error(`--since 값을 날짜로 읽지 못했다: ${SINCE_ARG}`);
  process.exit(1);
}
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SA_PATH = 'firebase-service-account.json';
initializeApp({
  credential: existsSync(SA_PATH) ? cert(JSON.parse(readFileSync(SA_PATH, 'utf8'))) : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
});
const db = getFirestore();
const prisma = new PrismaClient();

function describeTargets(): string {
  let host = '(DATABASE_URL 없음)';
  try {
    if (process.env.DATABASE_URL) host = new URL(process.env.DATABASE_URL).host;
  } catch {
    host = '(DATABASE_URL 해석 불가)';
  }
  const project = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '(자격증명 기본값)';
  return `대상 PG: ${host} · Firestore 프로젝트: ${project}`;
}

function toDate(v: unknown): Date {
  if (v instanceof Timestamp) return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date(0);
}

interface Row { id: string; organizationId: string; date: string; name: string; createdAt: Date; path: string }

async function main() {
  console.log(APPLY ? '=== 실행 (--apply) ===' : '=== dry-run — 쓰지 않는다 (--apply 로 실행) ===');
  console.log(describeTargets());
  if (SINCE) console.log(`증분 모드: ${SINCE.toISOString()} 뒤에 만든 문서만`);

  const snap = await db.collectionGroup('customHolidays').get();
  const notes: string[] = [];
  const rows: Row[] = [];
  for (const d of snap.docs) {
    const parent = d.ref.parent.parent;
    if (!parent || parent.parent.id !== 'organizations') { notes.push(`예상 밖 경로: ${d.ref.path}`); continue; }
    const x = d.data() as Record<string, unknown>;
    const createdAt = toDate(x.createdAt);
    if (SINCE && createdAt <= SINCE) continue;
    const date = typeof x.date === 'string' ? x.date.trim() : '';
    const name = typeof x.name === 'string' ? x.name.trim().slice(0, 50) : '';
    if (!DATE_RE.test(date)) { notes.push(`날짜 형식 오류: ${d.ref.path}`); continue; }
    if (!name) { notes.push(`이름 없음: ${d.ref.path}`); continue; }
    rows.push({ id: d.id, organizationId: parent.id, date, name, createdAt, path: d.ref.path });
  }

  const orgIds = [...new Set(rows.map((r) => r.organizationId))];
  const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds }, purgedAt: null }, select: { id: true } });
  const live = new Set(orgs.map((o) => o.id));

  const byKey = new Map<string, Row>();
  for (const r of rows) {
    if (!live.has(r.organizationId)) { notes.push(`PG에 없거나 파기된 기관: ${r.path}`); continue; }
    const key = `${r.organizationId}|${r.date}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, r); continue; }
    const [keep, drop] = r.createdAt > prev.createdAt ? [r, prev] : [prev, r];
    byKey.set(key, keep);
    notes.push(`중복 — 최근 것만 남김: ${drop.path} (남긴 문서 ${keep.path})`);
  }
  const candidates = [...byKey.values()];
  for (const n of notes) console.log(`  · ${n}`);
  console.log(`\nFirestore ${snap.size}건 → 넣을 후보 ${candidates.length}건`);

  const existing = await prisma.customHoliday.findMany({ where: { id: { in: candidates.map((c) => c.id) } }, select: { id: true } });
  const existingIds = new Set(existing.map((e) => e.id));
  console.log(`PG 에 이미 있는 같은 id ${existingIds.size}건 — 건너뛴다`);
  if (!APPLY) return;

  let written = 0;
  for (const r of candidates) {
    if (existingIds.has(r.id)) continue;
    try {
      await prisma.customHoliday.create({
        data: { id: r.id, organizationId: r.organizationId, date: r.date, name: r.name, createdAt: r.createdAt },
      });
      written++;
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') console.log(`  · 같은 기관·날짜가 PG 에 이미 있어 건너뜀: ${r.path}`);
      else throw err;
    }
  }
  console.log(`\n완료 — ${written}건 썼다`);
}

main()
  .then(async () => { await prisma.$disconnect(); process.exit(0); })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
