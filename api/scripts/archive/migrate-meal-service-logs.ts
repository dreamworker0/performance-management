/**
 * 백필: Firestore mealServiceLogs/* → PG meal_service_logs
 * (Firestore 종결 A1 — docs/plans/2026-09-12-firestore-exit-plan.md §2-1)
 *
 * 기본은 **dry-run** 이다. 실제로 쓰려면 --apply.
 *   npx tsx scripts/archive/migrate-meal-service-logs.ts                         # 전체 dry-run
 *   npx tsx scripts/archive/migrate-meal-service-logs.ts --apply                 # 전체 넣기
 *   npx tsx scripts/archive/migrate-meal-service-logs.ts --since=2026-10-15T09:00:00Z --apply
 *
 * ⚠️ 운영에 돌릴 때는 셸에서 DATABASE_URL 을 운영 값으로 먼저 설정한다 — api/.env 는 개발 브랜치다.
 *   첫 줄의 "대상 PG" 호스트가 ep-summer-sun-… 인지 확인한다.
 *
 * 순서
 *   ① 마이그레이션(migrate_only, 호스티드) → API 배포(deploy_only) → 전체 백필(--apply)
 *   ② 프론트 전환 + rules 차단 PR 배포 직후 → **--since=<①의 백필 시각> --apply 딱 한 번**
 *      ①과 ② 사이에 옛 화면이 Firestore 에 쓰거나 고친 일지만 반영한다. --since 없이 다시 돌리면
 *      ② 이후 PG 에서 지운 일지가 되살아날 수 있다(Firestore 원본은 정리 전까지 남아 있다).
 *
 * 변환 규칙
 *   - id 는 Firestore 문서 id 를 그대로 쓴다 — 다시 돌려도 같은 행을 가리킨다
 *   - 전체 모드: 이미 있는 id 는 건너뛴다. --since 모드: 그 뒤에 바뀐 문서는 덮어쓴다(upsert)
 *   - 같은 (기관·사업·날짜·작성자)가 여럿이면 updatedAt 이 가장 늦은 것 하나만 넣고 보고한다
 *   - 기관이 PG 에 없거나 파기됐으면, 날짜 형식이 깨졌으면 넣지 않고 보고한다
 *   - categoryName·createdByName 은 Firestore 의 스냅샷을 그대로 쓴다(그 시점의 이름이 맞다)
 *   - 칸 길이를 넘는 글은 잘라서 넣고 보고한다
 *   - Firestore 문서는 지우지 않는다
 *
 * 메뉴·건의사항 같은 자유 기재 내용은 출력하지 않는다.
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
const LIMITS = { menu: 1000, personnel: 500, issues: 1000, unreceivedReason: 500, notes: 1000, categoryName: 200, createdByName: 50 } as const;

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

function toDate(v: unknown): Date | null {
  if (v instanceof Timestamp) return v.toDate();
  if (v instanceof Date) return v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

type Row = {
  id: string;
  organizationId: string;
  categoryId: string;
  categoryName: string;
  date: string;
  menu: string;
  photoUrls: string[];
  personnel: string;
  issues: string;
  unreceivedReason: string;
  notes: string;
  createdById: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
};

async function main() {
  console.log(APPLY ? '=== 실행 (--apply) ===' : '=== dry-run — 쓰지 않는다 (--apply 로 실행) ===');
  console.log(describeTargets());
  if (SINCE) console.log(`증분 모드: ${SINCE.toISOString()} 뒤에 바뀐 문서만 (있으면 덮어쓴다)`);

  const snap = await db.collection('mealServiceLogs').get();
  const notes: string[] = [];
  const rows: Row[] = [];
  for (const d of snap.docs) {
    const x = d.data() as Record<string, unknown>;
    const s = (k: string) => (typeof x[k] === 'string' ? (x[k] as string).trim() : '');
    const cut = (k: keyof typeof LIMITS) => {
      const v = s(k);
      if (v.length > LIMITS[k]) notes.push(`${k} ${v.length}자 → ${LIMITS[k]}자로 자름: ${d.id}`);
      return v.slice(0, LIMITS[k]);
    };
    const createdAt = toDate(x.createdAt) ?? new Date(0);
    const updatedAt = toDate(x.updatedAt) ?? createdAt;
    if (SINCE && updatedAt <= SINCE) continue;
    const date = s('date');
    if (!s('organizationId') || !s('categoryId') || !s('createdById')) { notes.push(`필수 칸 없음: ${d.id}`); continue; }
    if (!DATE_RE.test(date)) { notes.push(`날짜 형식 오류: ${d.id}`); continue; }
    rows.push({
      id: d.id,
      organizationId: s('organizationId'),
      categoryId: s('categoryId'),
      categoryName: cut('categoryName'),
      date,
      menu: cut('menu'),
      photoUrls: Array.isArray(x.photoUrls) ? x.photoUrls.filter((u): u is string => typeof u === 'string') : [],
      personnel: cut('personnel'),
      issues: cut('issues'),
      unreceivedReason: cut('unreceivedReason'),
      notes: cut('notes'),
      createdById: s('createdById'),
      createdByName: cut('createdByName'),
      createdAt,
      updatedAt,
    });
  }

  // 살아 있는 기관만
  const orgIds = [...new Set(rows.map((r) => r.organizationId))];
  const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds }, purgedAt: null }, select: { id: true } });
  const live = new Set(orgs.map((o) => o.id));

  // (기관·사업·날짜·작성자) 중복은 가장 최근 것 하나만
  const byKey = new Map<string, Row>();
  for (const r of rows) {
    if (!live.has(r.organizationId)) { notes.push(`PG에 없거나 파기된 기관: ${r.id}`); continue; }
    const key = `${r.organizationId}|${r.categoryId}|${r.date}|${r.createdById}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, r); continue; }
    const [keep, drop] = r.updatedAt > prev.updatedAt ? [r, prev] : [prev, r];
    byKey.set(key, keep);
    notes.push(`중복 — 최근 것만 남김: ${drop.id} (남긴 문서 ${keep.id})`);
  }
  const candidates = [...byKey.values()];
  for (const n of notes) console.log(`  · ${n}`);
  console.log(`\nFirestore ${snap.size}건 → 넣을 후보 ${candidates.length}건`);

  const existing = await prisma.mealServiceLog.findMany({
    where: { id: { in: candidates.map((c) => c.id) } },
    select: { id: true },
  });
  const existingIds = new Set(existing.map((e) => e.id));
  console.log(`PG 에 이미 있는 같은 id ${existingIds.size}건 — ${SINCE ? '증분 모드라 덮어쓴다' : '건너뛴다'}`);
  if (!APPLY) return;

  let written = 0;
  for (const r of candidates) {
    if (!SINCE && existingIds.has(r.id)) continue;
    const { id, ...data } = r;
    try {
      await prisma.mealServiceLog.upsert({ where: { id }, create: { id, ...data }, update: data });
      written++;
    } catch (err) {
      // 같은 키의 다른 id 가 이미 PG 에 있다(새 화면으로 다시 쓴 경우) — PG 쪽을 남긴다
      if ((err as { code?: string })?.code === 'P2002') console.log(`  · 같은 날짜·사업·작성자 일지가 PG 에 이미 있어 건너뜀: ${id}`);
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
