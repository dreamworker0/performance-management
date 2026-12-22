/**
 * Firestore 종결 A1 사전 실측(A0) — 급식 운영일지 `mealServiceLogs/*`
 *
 * **읽기 전용이다.** Firestore·PG 어디에도 쓰지 않는다.
 * PG 이관(MealServiceLog, @@unique([organizationId, categoryId, date, createdById]))을
 * 막을 수 있는 것을 센다.
 *   ① 기관별 문서 수
 *   ② 같은 (기관·사업·날짜·작성자) 중복 — unique 제약이 백필을 막는다
 *   ③ 비었거나 형식이 깨진 값(날짜 YYYY-MM-DD, 필수 칸)
 *   ④ 글자 수 최댓값 — 칸 길이를 정한다
 *   ⑤ 사진 URL 형식 — 서버 검증 규칙을 정한다
 *   ⑥ (DATABASE_URL 이 있으면) PG에 없는 기관 · 그 기관 소속이 아닌 사업 · 급식 사업이 아닌 사업
 *
 * 메뉴·건의사항 같은 자유 기재 내용은 출력하지 않는다 — 문서 id·길이·개수만 찍는다.
 *
 * 실행 (api/ 에서): npx tsx scripts/archive/check-meal-service-logs-a0.ts
 *   운영 PG를 보려면 셸에서 DATABASE_URL 을 운영 값으로 먼저 설정한다(api/.env 는 개발 브랜치).
 * 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-1, §3(A0)
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { PrismaClient } from '@prisma/client';

const SA_PATH = 'firebase-service-account.json';
initializeApp({
  credential: existsSync(SA_PATH) ? cert(JSON.parse(readFileSync(SA_PATH, 'utf8'))) : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
});
const db = getFirestore();

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_FIELDS = ['menu', 'personnel', 'issues', 'unreceivedReason', 'notes', 'categoryName', 'createdByName'] as const;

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

interface Row {
  id: string;
  orgId: string;
  categoryId: string;
  date: string;
  createdById: string;
  data: Record<string, unknown>;
}

async function main() {
  console.log(describeTargets());
  const snap = await db.collection('mealServiceLogs').get();
  const rows: Row[] = snap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    const s = (k: string) => (typeof data[k] === 'string' ? (data[k] as string) : '');
    return { id: d.id, orgId: s('organizationId'), categoryId: s('categoryId'), date: s('date'), createdById: s('createdById'), data };
  });

  console.log('\n=== ① 기관별 문서 수 ===');
  const byOrg = new Map<string, number>();
  for (const r of rows) byOrg.set(r.orgId, (byOrg.get(r.orgId) ?? 0) + 1);
  console.log(`전체 ${rows.length}건 / 기관 ${byOrg.size}곳`);
  for (const [org, n] of [...byOrg].sort((a, b) => b[1] - a[1])) console.log(`  ${org || '(기관 없음)'}: ${n}`);

  console.log('\n=== ② (기관·사업·날짜·작성자) 중복 ===');
  const byKey = new Map<string, Row[]>();
  for (const r of rows) {
    const k = `${r.orgId}|${r.categoryId}|${r.date}|${r.createdById}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  let dup = 0;
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    dup++;
    console.log(`  ${group[0]!.orgId} ${group[0]!.date} × ${group.length}: ${group.map((g) => g.id).join(', ')}`);
  }
  console.log(dup === 0 ? '  없음' : `  중복 묶음 ${dup}개`);

  console.log('\n=== ③ 비었거나 깨진 값 ===');
  const bad: string[] = [];
  for (const r of rows) {
    const why: string[] = [];
    if (!r.orgId) why.push('기관 없음');
    if (!r.categoryId) why.push('사업 없음');
    if (!r.createdById) why.push('작성자 없음');
    if (!DATE_RE.test(r.date)) why.push(`날짜 형식(${r.date.length}자)`);
    const urls = r.data.photoUrls;
    if (urls !== undefined && !Array.isArray(urls)) why.push('photoUrls 배열 아님');
    for (const f of TEXT_FIELDS) {
      const v = r.data[f];
      if (v !== undefined && v !== null && typeof v !== 'string') why.push(`${f} 문자열 아님(${typeof v})`);
    }
    if (why.length) bad.push(`  ${r.id}: ${why.join(', ')}`);
  }
  bad.forEach((b) => console.log(b));
  console.log(bad.length === 0 ? '  없음' : `  ${bad.length}건`);

  console.log('\n=== ④ 글자 수 최댓값 ===');
  for (const f of TEXT_FIELDS) {
    const lens = rows.map((r) => (typeof r.data[f] === 'string' ? (r.data[f] as string).length : 0));
    console.log(`  ${f}: 최대 ${Math.max(0, ...lens)}자`);
  }
  const photoCounts = rows.map((r) => (Array.isArray(r.data.photoUrls) ? r.data.photoUrls.length : 0));
  console.log(`  photoUrls: 문서당 최대 ${Math.max(0, ...photoCounts)}개`);

  console.log('\n=== ⑤ 사진 URL 형식 (호스트·경로 앞부분만) ===');
  const shapes = new Map<string, number>();
  let wrongOrg = 0;
  for (const r of rows) {
    for (const u of Array.isArray(r.data.photoUrls) ? r.data.photoUrls : []) {
      try {
        const url = new URL(String(u));
        const path = decodeURIComponent(url.pathname);
        const shape = `${url.host}${path.replace(/\/o\/mealServicePhotos\/[^/]+\/.*/, '/o/mealServicePhotos/{기관}/{파일}')}`;
        shapes.set(shape, (shapes.get(shape) ?? 0) + 1);
        if (!path.includes(`/o/mealServicePhotos/${r.orgId}/`)) wrongOrg++;
      } catch {
        shapes.set('(URL 아님)', (shapes.get('(URL 아님)') ?? 0) + 1);
      }
    }
  }
  for (const [s, n] of shapes) console.log(`  ${s}: ${n}`);
  console.log(`  다른 기관 경로를 가리키는 사진: ${wrongOrg}건`);

  console.log('\n=== ⑥ PG 참조 유효성 ===');
  if (!process.env.DATABASE_URL) {
    console.log('  DATABASE_URL 이 없어 건너뛴다');
    return;
  }
  const prisma = new PrismaClient();
  try {
    const orgIds = [...byOrg.keys()].filter(Boolean);
    const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, purgedAt: true } });
    const live = new Set(orgs.filter((o) => !o.purgedAt).map((o) => o.id));
    for (const id of orgIds.filter((i) => !live.has(i))) console.log(`  PG에 없거나 파기된 기관: ${id} (${byOrg.get(id)}건)`);
    const cats = await prisma.category.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.categoryId).filter(Boolean))] } },
      select: { id: true, organizationId: true, isMealService: true },
    });
    const catById = new Map(cats.map((c) => [c.id, c]));
    let missing = 0, otherOrg = 0, notMeal = 0;
    for (const r of rows) {
      const c = catById.get(r.categoryId);
      if (!c) missing++;
      else if (c.organizationId !== r.orgId) otherOrg++;
      else if (!c.isMealService) notMeal++;
    }
    console.log(`  없는 사업 ${missing}건 · 다른 기관 사업 ${otherOrg}건 · 급식 사업 아님 ${notMeal}건`);
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
