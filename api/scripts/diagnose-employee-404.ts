/**
 * Sentry JAVASCRIPT-REACT-67 진단 — /admin/employees 의 PATCH 404 원인 확인.
 *
 * 읽기 전용이다. 아무것도 쓰지 않는다.
 *
 * 실행:  cd api && npx tsx scripts/diagnose-employee-404.ts
 *
 * 확인하는 가설 둘:
 *  (A) 관리자 소속 기관이 soft-delete 상태 → 미들웨어가 organizationId를 null로 만들고
 *      (api/src/middleware/auth.ts:107), 목록 라우트의 where가 비어 전 기관이 반환되며
 *      PATCH는 전부 404가 된다. 멀티테넌트 격리 위반이기도 하다.
 *  (B) 대상 직원들의 organizationId가 관리자와 다르다(퇴사·기관 이동·제거).
 *      이 경우 목록에 나온 이유를 따로 설명해야 한다(프론트 5분 SWR 캐시 등).
 */
import { prisma } from '../src/lib/prisma.js';

// Sentry 이벤트에서 얻은 값
const ADMIN_UID = '0EQ7eRAshdVLbHLP29S8odKft1N2';
const ADMIN_EMAIL = 'myeong1213@happykd.or.kr';
const TAGGED_ORG_ID = 'n8T9h38QCTMcripCyTr4';
// Cloud Run 로그에서 404가 난 PATCH 대상들
const TARGET_IDS = ['40lOjAxUlPWmy4uLag3J', 'HEOIuf6U3NQDkXMOr7j4', 'dJmv1QAte1wLPKf7QFjT'];

async function main() {
  console.log('=== 1. 관리자 본인 ===');
  const admin = await prisma.user.findUnique({
    where: { id: ADMIN_UID },
    select: {
      id: true, email: true, name: true, role: true, status: true,
      organizationId: true, teamId: true,
      organization: { select: { id: true, name: true, status: true, deletedAt: true } },
    },
  });
  if (!admin) {
    console.log(`  PG에 행 없음 (uid=${ADMIN_UID}, email=${ADMIN_EMAIL})`);
    console.log('  → 이 경우 authenticate가 404 "등록되지 않은 사용자입니다"를 낸다. 증상과 다름.');
  } else {
    console.log(`  id=${admin.id} email=${admin.email} role=${admin.role} status=${admin.status}`);
    console.log(`  organizationId=${admin.organizationId}`);
    console.log(`  org: ${admin.organization?.name ?? '(없음)'} status=${admin.organization?.status ?? '-'} deletedAt=${admin.organization?.deletedAt ?? '-'}`);

    const effectiveOrgId = admin.organization?.status === 'deleted' ? null : admin.organizationId;
    console.log(`  → 미들웨어가 주입할 r.organizationId = ${effectiveOrgId}`);
    if (effectiveOrgId === null) {
      console.log('  *** 가설 A 성립: null 이면 목록 where가 비어 전 기관이 반환되고 PATCH는 전부 404 ***');
    }
    if (admin.organizationId !== TAGGED_ORG_ID) {
      console.log(`  주의: Sentry 태그의 organizationId(${TAGGED_ORG_ID})와 PG 값이 다르다.`);
    }
  }

  console.log('\n=== 2. 404가 난 PATCH 대상들 ===');
  for (const id of TARGET_IDS) {
    const u = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true, email: true, name: true, role: true, status: true,
        organizationId: true, disabledAt: true,
        organization: { select: { name: true, status: true } },
      },
    });
    if (!u) {
      console.log(`  ${id}: PG에 행 없음 → 404의 직접 원인`);
      continue;
    }
    const sameOrg = admin ? u.organizationId === (admin.organization?.status === 'deleted' ? null : admin.organizationId) : null;
    console.log(`  ${id}: ${u.name ?? '(이름없음)'} <${u.email ?? '-'}> role=${u.role} status=${u.status}`);
    console.log(`     organizationId=${u.organizationId} (${u.organization?.name ?? '없음'} / ${u.organization?.status ?? '-'})  관리자와 동일org=${sameOrg}`);
  }

  console.log('\n=== 3. 태그된 기관 상태 ===');
  const org = await prisma.organization.findUnique({
    where: { id: TAGGED_ORG_ID },
    select: { id: true, name: true, status: true, deletedAt: true, approvedAt: true, createdAt: true },
  });
  console.log(org ? JSON.stringify(org, null, 2) : `  ${TAGGED_ORG_ID}: 기관 행 없음`);

  console.log('\n=== 4. 참고: 소속 기관이 deleted 인 활성 사용자 수 ===');
  console.log('    (가설 A에 해당하는 사용자가 더 있는지 — 전 기관 목록 노출 위험 범위)');
  const affected = await prisma.user.count({
    where: { status: 'active', organization: { status: 'deleted' } },
  });
  console.log(`    ${affected}명`);
}

main()
  .catch((e) => { console.error('진단 실패:', e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
