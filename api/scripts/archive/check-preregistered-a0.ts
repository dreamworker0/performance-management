/**
 * Firestore 종결 A2 사전 실측(A0) — 사전 등록 직원 `organizations/{orgId}/preRegistered/*`
 *
 * **읽기 전용이다.** Firestore·PG 어디에도 쓰지 않는다.
 * PG 이관(PreRegisteredEmployee, @@unique([organizationId, email]))을 막을 수 있는 것을 센다.
 *   ① 기관별 문서 수
 *   ② 같은 기관 안 이메일 중복(대소문자·앞뒤 공백 무시) — unique 제약이 백필을 막는다
 *   ③ 소문자가 아닌 이메일 — 가입 매칭은 소문자로 찾으므로 지금도 승계되지 않는 문서다
 *   ④ 이메일·이름이 비었거나 형식이 깨진 문서
 *   ⑤ (DATABASE_URL 이 있으면) PG에 없는 기관 · 그 기관 소속이 아닌 teamId
 *
 * 개인정보 원문(이름·이메일)은 출력하지 않는다 — 문서 id와 마스킹한 이메일만 찍는다.
 *
 * 실행 (api/ 에서):
 *   (api/firebase-service-account.json 이 없으면) gcloud auth application-default login
 *   npx tsx scripts/archive/check-preregistered-a0.ts
 * 계획: docs/plans/2026-09-12-firestore-exit-plan.md §2-4, §3(A0)
 */
import 'dotenv/config';
import { existsSync, readFileSync } from 'node:fs';
import { initializeApp, applicationDefault, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { PrismaClient } from '@prisma/client';

// firebase-admin 14는 네임스페이스 API(admin.apps·admin.credential)가 없다 — 모듈러로 쓴다.
// 로컬 API 개발과 같은 서비스 계정 파일(api/firebase-service-account.json)이 있으면 그것을,
// 없으면 gcloud ADC를 쓴다.
const SA_PATH = 'firebase-service-account.json';
initializeApp({
  credential: existsSync(SA_PATH) ? cert(JSON.parse(readFileSync(SA_PATH, 'utf8'))) : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT,
});
const db = getFirestore();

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** hong.gildong@x.com → ho***@x.com */
function mask(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

interface Row {
  orgId: string;
  docId: string;
  email: string;
  nameEmpty: boolean;
  teamId: string | null;
  hasRole: boolean;
}

async function main() {
  console.log(describeTargets());
  const snap = await db.collectionGroup('preRegistered').get();
  const rows: Row[] = [];
  for (const d of snap.docs) {
    // organizations/{orgId}/preRegistered/{id} 만 센다. 같은 이름의 다른 경로가 있으면 따로 알린다.
    const parent = d.ref.parent.parent;
    if (!parent || parent.parent.id !== 'organizations') {
      console.log(`⚠️  예상 밖 경로: ${d.ref.path}`);
      continue;
    }
    const data = d.data() as Record<string, unknown>;
    rows.push({
      orgId: parent.id,
      docId: d.id,
      email: typeof data.email === 'string' ? data.email : '',
      nameEmpty: !(typeof data.name === 'string' && data.name.trim()),
      teamId: typeof data.teamId === 'string' && data.teamId ? data.teamId : null,
      hasRole: data.role !== undefined,
    });
  }

  console.log('\n=== ① 기관별 문서 수 ===');
  const byOrg = new Map<string, Row[]>();
  for (const r of rows) byOrg.set(r.orgId, [...(byOrg.get(r.orgId) ?? []), r]);
  console.log(`전체 ${rows.length}건 / 기관 ${byOrg.size}곳`);
  for (const [orgId, list] of [...byOrg].sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${orgId}: ${list.length}`);
  }

  console.log('\n=== ② 같은 기관 안 이메일 중복 (소문자·trim 기준) ===');
  let dupGroups = 0;
  for (const [orgId, list] of byOrg) {
    const byEmail = new Map<string, Row[]>();
    for (const r of list) {
      const key = r.email.trim().toLowerCase();
      if (!key) continue;
      byEmail.set(key, [...(byEmail.get(key) ?? []), r]);
    }
    for (const [key, group] of byEmail) {
      if (group.length < 2) continue;
      dupGroups++;
      console.log(`  ${orgId} ${mask(key)} × ${group.length}: ${group.map((g) => g.docId).join(', ')}`);
    }
  }
  console.log(dupGroups === 0 ? '  없음' : `  중복 묶음 ${dupGroups}개`);

  console.log('\n=== ③ 소문자·trim 이 아닌 이메일 (지금도 가입 승계가 안 되는 문서) ===');
  const notNormalized = rows.filter((r) => r.email && r.email !== r.email.trim().toLowerCase());
  for (const r of notNormalized) console.log(`  ${r.orgId}/${r.docId} ${mask(r.email.trim().toLowerCase())}`);
  console.log(notNormalized.length === 0 ? '  없음' : `  ${notNormalized.length}건`);

  console.log('\n=== ④ 비었거나 깨진 값 ===');
  const badEmail = rows.filter((r) => !EMAIL_RE.test(r.email.trim()));
  const noName = rows.filter((r) => r.nameEmpty);
  for (const r of badEmail) console.log(`  이메일 형식 오류: ${r.orgId}/${r.docId}`);
  for (const r of noName) console.log(`  이름 없음: ${r.orgId}/${r.docId}`);
  console.log(`  이메일 오류 ${badEmail.length}건 · 이름 없음 ${noName.length}건`);
  console.log(`  (참고) role 필드가 있는 문서 ${rows.filter((r) => r.hasRole).length}건 — 이관하지 않고 버린다`);

  console.log('\n=== ⑤ PG 참조 유효성 ===');
  if (!process.env.DATABASE_URL) {
    console.log('  DATABASE_URL 이 없어 건너뛴다');
    return;
  }
  const prisma = new PrismaClient();
  try {
    const orgIds = [...byOrg.keys()];
    const orgs = await prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true } });
    const known = new Set(orgs.map((o) => o.id));
    const missingOrgs = orgIds.filter((id) => !known.has(id));
    for (const id of missingOrgs) console.log(`  PG에 없는 기관: ${id} (${byOrg.get(id)!.length}건)`);

    const withTeam = rows.filter((r) => r.teamId && known.has(r.orgId));
    const teams = await prisma.team.findMany({
      where: { id: { in: [...new Set(withTeam.map((r) => r.teamId!))] } },
      select: { id: true, organizationId: true },
    });
    const teamOrg = new Map(teams.map((t) => [t.id, t.organizationId]));
    const badTeams = withTeam.filter((r) => teamOrg.get(r.teamId!) !== r.orgId);
    for (const r of badTeams) {
      const why = teamOrg.has(r.teamId!) ? '다른 기관의 팀' : '없는 팀';
      console.log(`  ${why}: ${r.orgId}/${r.docId} teamId=${r.teamId}`);
    }
    console.log(`  없는 기관 ${missingOrgs.length}곳 · 잘못된 teamId ${badTeams.length}건 (teamId 있는 문서 ${withTeam.length}건 중)`);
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
