/**
 * 백필: Firestore organizations/{orgId}/preRegistered/* → PG pre_registered_employees
 * (Firestore 종결 A2 — docs/plans/2026-09-12-firestore-exit-plan.md §2-4)
 *
 * 기본은 **dry-run** 이다. 무엇을 넣을지 세기만 한다. 실제로 쓰려면 --apply.
 *   npx tsx scripts/archive/migrate-pre-registered.ts            # dry-run
 *   npx tsx scripts/archive/migrate-pre-registered.ts --apply    # PG 에 넣는다
 *
 * 순서: 마이그레이션(migrate_only) → API 배포(deploy_only) → 이 스크립트.
 * 프론트 전환 PR 이 배포된 뒤 **한 번 더** 돌린다 — 그사이 옛 프론트(PWA 캐시)가 Firestore 에
 * 쓴 것을 거둔다. 과도기 동안은 다시 돌려도 안전했다:
 *   - (organizationId, email) 이 이미 있으면 건너뛴다(createMany skipDuplicates)
 *   - 과도기 API 는 PG 에서 지울 때(삭제·가입 승계) 같은 이메일의 Firestore 문서도 지웠다
 *
 * ⚠️ rules 차단 PR(3/3)이 배포된 뒤에는 **바로 한 번만** 돌리고 다시 돌리지 않는다.
 *   그 PR 이 위 Firestore 정리를 걷어냈으므로, 그 뒤에 PG 에서 지운 사람(삭제·가입)은
 *   Firestore 에 남아 있다 — 다시 돌리면 되살아난다. 마지막 실행 뒤 Firestore preRegistered
 *   문서는 정리(삭제)한다.
 *
 * 변환 규칙
 *   - email 은 소문자·trim. 형식이 깨졌거나 이름이 없으면 넣지 않고 보고한다
 *   - 같은 기관 안 같은 이메일이 여럿이면 createdAt 이 가장 늦은 것 하나만 넣고 보고한다
 *   - teamId 가 그 기관의 팀이 아니면(없는 팀·다른 기관) null 로 넣고 보고한다
 *   - PG 에 없는 기관(파기된 기관 포함)의 문서는 넣지 않고 보고한다
 *   - role 필드는 버린다 — 가입 때 아무도 읽지 않았다
 *   - Firestore 문서는 지우지 않는다. 정리는 rules 차단 뒤 사용자가 따로 한다
 *
 * 개인정보 원문(이름·이메일)은 출력하지 않는다.
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { PrismaClient } from '@prisma/client';

const APPLY = process.argv.includes('--apply');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// firebase-admin 14는 네임스페이스 API가 없다 — 모듈러로 쓴다(check-preregistered-a0.ts 와 같다).
const SA_PATH = 'firebase-service-account.json';
initializeApp({
  credential: existsSync(SA_PATH) ? cert(JSON.parse(readFileSync(SA_PATH, 'utf8'))) : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
});
const db = getFirestore();
const prisma = new PrismaClient();

/**
 * 어느 DB·프로젝트를 보는지 먼저 찍는다(비밀번호는 찍지 않는다).
 * api/.env 의 DATABASE_URL 은 **개발 브랜치**다(ep-broad-sea-…). 운영은 ep-summer-sun-… —
 * 운영에 돌리려면 셸에서 DATABASE_URL 을 운영 값으로 먼저 설정한다(dotenv 는 이미 있는 값을 덮지 않는다).
 */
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
  return new Date(0); // 시각을 모르면 가장 오래된 것으로 취급 — 중복일 때 밀린다
}

interface Candidate {
  path: string;
  organizationId: string;
  name: string;
  email: string;
  teamId: string | null;
  createdAt: Date;
}

async function main() {
  console.log(APPLY ? '=== 실행 (--apply) ===' : '=== dry-run — 쓰지 않는다 (--apply 로 실행) ===');
  console.log(describeTargets());

  const snap = await db.collectionGroup('preRegistered').get();
  const skipped: string[] = [];
  const raw: Candidate[] = [];
  for (const d of snap.docs) {
    const parent = d.ref.parent.parent;
    if (!parent || parent.parent.id !== 'organizations') {
      skipped.push(`예상 밖 경로: ${d.ref.path}`);
      continue;
    }
    const data = d.data() as Record<string, unknown>;
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const name = typeof data.name === 'string' ? data.name.trim().slice(0, 50) : '';
    if (!EMAIL_RE.test(email) || email.length > 255) { skipped.push(`이메일 형식 오류: ${d.ref.path}`); continue; }
    if (!name) { skipped.push(`이름 없음: ${d.ref.path}`); continue; }
    raw.push({
      path: d.ref.path,
      organizationId: parent.id,
      name,
      email,
      teamId: typeof data.teamId === 'string' && data.teamId ? data.teamId : null,
      createdAt: toDate(data.createdAt),
    });
  }

  // PG 에 있고 파기되지 않은 기관만
  const orgIds = [...new Set(raw.map((c) => c.organizationId))];
  const orgs = await prisma.organization.findMany({
    where: { id: { in: orgIds }, purgedAt: null },
    select: { id: true },
  });
  const liveOrgs = new Set(orgs.map((o) => o.id));

  // 같은 기관의 팀만
  const teams = await prisma.team.findMany({
    where: { organizationId: { in: [...liveOrgs] } },
    select: { id: true, organizationId: true },
  });
  const teamOrg = new Map(teams.map((t) => [t.id, t.organizationId]));

  const byKey = new Map<string, Candidate>();
  let dupDropped = 0;
  let teamCleared = 0;
  for (const c of raw) {
    if (!liveOrgs.has(c.organizationId)) { skipped.push(`PG에 없거나 파기된 기관: ${c.path}`); continue; }
    if (c.teamId && teamOrg.get(c.teamId) !== c.organizationId) {
      skipped.push(`teamId 비움(그 기관의 팀이 아님): ${c.path}`);
      c.teamId = null;
      teamCleared++;
    }
    const key = `${c.organizationId}|${c.email}`;
    const prev = byKey.get(key);
    if (!prev) { byKey.set(key, c); continue; }
    dupDropped++;
    const [keep, drop] = c.createdAt > prev.createdAt ? [c, prev] : [prev, c];
    byKey.set(key, keep);
    skipped.push(`중복 이메일 — 최근 것만 남김: ${drop.path} (남긴 문서 ${keep.path})`);
  }

  const rows = [...byKey.values()];
  for (const line of skipped) console.log(`  · ${line}`);
  console.log(`\nFirestore ${snap.size}건 → 넣을 후보 ${rows.length}건 ` +
    `(중복 제외 ${dupDropped} · teamId 비움 ${teamCleared} · 건너뜀 ${skipped.length - dupDropped - teamCleared})`);

  if (!APPLY) {
    const existing = await prisma.preRegisteredEmployee.count({ where: { organizationId: { in: [...liveOrgs] } } });
    console.log(`PG 에 이미 있는 행 ${existing}건 — --apply 시 같은 (기관, 이메일)은 건너뛴다`);
    return;
  }

  let inserted = 0;
  for (const orgId of liveOrgs) {
    const data = rows
      .filter((r) => r.organizationId === orgId)
      .map((r) => ({ organizationId: r.organizationId, name: r.name, email: r.email, teamId: r.teamId, createdAt: r.createdAt }));
    if (data.length === 0) continue;
    const res = await prisma.preRegisteredEmployee.createMany({ data, skipDuplicates: true });
    inserted += res.count;
    console.log(`  ${orgId}: ${res.count}/${data.length}건 넣음`);
  }
  console.log(`\n완료 — ${inserted}건 넣음 (나머지는 이미 있던 행)`);
}

main()
  .then(async () => { await prisma.$disconnect(); process.exit(0); })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
