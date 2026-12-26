/**
 * seed.ts — 테스트/개발용 시드 (npm run db:seed 로 실행)
 *
 * ⚠️ 절대 운영 DB에 실행하지 말 것. DATABASE_URL이 로컬 PG나 Neon 테스트 브랜치를 가리킬 때만 사용한다.
 * Cloud SQL Auth Proxy를 켠 세션에서는 127.0.0.1 이 운영 DB(이름 perfmgmt)이므로 실행하지 않는다.
 * (E2E·통합 테스트 전제 데이터: 승인된 기관 1 + admin 1 + leaf 사업 1 + 이용자 2 + 등록 명단)
 *
 * 멱등: 고정 code/clientNumber로 upsert하므로 반복 실행해도 중복이 생기지 않는다.
 * seed에 쓰는 User.id는 Firebase Auth 에뮬레이터에서 만들 admin UID와 일치시켜야
 * 로그인 후 API 호출이 이 기관 데이터에 매핑된다(SEED_ADMIN_UID env로 주입).
 */
import { prisma } from './prisma.js';

const ADMIN_UID = process.env.SEED_ADMIN_UID || 'e2e-admin-uid';
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'e2e-admin@example.com';
// E2E 인증 픽스처(e2e/auth.setup.ts)가 Auth 에뮬레이터에 같은 UID로 계정을 만든다.
// API는 역할·기관을 클레임이 아니라 이 DB 행에서 읽으므로(middleware/auth.ts),
// 여기 없는 사용자는 로그인해도 404가 된다.
const EMPLOYEE_UID = process.env.SEED_EMPLOYEE_UID || 'e2e-employee-uid';
const EMPLOYEE_EMAIL = process.env.SEED_EMPLOYEE_EMAIL || 'e2e-employee@example.com';
const NUTRITIONIST_UID = process.env.SEED_NUTRITIONIST_UID || 'e2e-nutritionist-uid';
const NUTRITIONIST_EMAIL = process.env.SEED_NUTRITIONIST_EMAIL || 'e2e-nutritionist@example.com';
const ORG_CODE = 'E2E-ORG';
const FISCAL_YEAR = 2026;

async function main() {
    // 운영 DB 오염 방지 가드: 운영 호스트로 보이면 즉시 중단.
    const url = process.env.DATABASE_URL || '';
    if (/prod|production/i.test(url) && !process.env.SEED_ALLOW_PROD) {
        throw new Error('DATABASE_URL이 운영으로 보입니다. 시드를 중단합니다. (테스트 브랜치에서만 실행)');
    }

    // 1) 기관
    const org = await prisma.organization.upsert({
        where: { code: ORG_CODE },
        update: {},
        create: { name: 'E2E 테스트 기관', code: ORG_CODE, activeFiscalYear: FISCAL_YEAR },
    });

    // 2) admin 사용자 (Firebase Auth 에뮬레이터 UID와 일치해야 함)
    await prisma.user.upsert({
        where: { id: ADMIN_UID },
        update: { organizationId: org.id, role: 'admin', status: 'active' },
        create: {
            id: ADMIN_UID,
            email: ADMIN_EMAIL,
            name: 'E2E 관리자',
            role: 'admin',
            status: 'active',
            organizationId: org.id,
        },
    });

    // 2-1) 일반 직원 — 실적 입력 흐름용. 기본 권한이 records:write다.
    await prisma.user.upsert({
        where: { id: EMPLOYEE_UID },
        update: { organizationId: org.id, role: 'employee', status: 'active' },
        create: {
            id: EMPLOYEE_UID,
            email: EMPLOYEE_EMAIL,
            name: 'E2E 직원',
            role: 'employee',
            status: 'active',
            organizationId: org.id,
        },
    });

    // 2-2) 영양사 — 기본 권한이 dashboard 하나뿐이라 실적 API가 403이어야 한다.
    //      페이지 권한 게이트(2026-09-03)의 회귀 방어용 계정.
    await prisma.user.upsert({
        where: { id: NUTRITIONIST_UID },
        update: { organizationId: org.id, role: 'nutritionist', status: 'active' },
        create: {
            id: NUTRITIONIST_UID,
            email: NUTRITIONIST_EMAIL,
            name: 'E2E 영양사',
            role: 'nutritionist',
            status: 'active',
            organizationId: org.id,
        },
    });

    // 3) 사업 트리 — 루트 → leaf 1개
    const rootPath = `/${FISCAL_YEAR}/복지사업`;
    const root = await prisma.category.upsert({
        where: { organizationId_fiscalYear_path: { organizationId: org.id, fiscalYear: FISCAL_YEAR, path: rootPath } },
        update: {},
        create: { organizationId: org.id, parentId: null, level: 0, path: rootPath, name: '복지사업', isLeaf: false, fiscalYear: FISCAL_YEAR, assignedTeamIds: [], assignedUserIds: [], sessionLabels: [] },
    });
    const leafPath = `${rootPath}/노인상담`;
    const leaf = await prisma.category.upsert({
        where: { organizationId_fiscalYear_path: { organizationId: org.id, fiscalYear: FISCAL_YEAR, path: leafPath } },
        update: {},
        create: { organizationId: org.id, parentId: root.id, level: 1, path: leafPath, name: '노인상담', isLeaf: true, fiscalYear: FISCAL_YEAR, assignedTeamIds: [], assignedUserIds: [], sessionLabels: [] },
    });

    // 4) 이용자 2명
    const clientDefs = [
        { clientNumber: 'E2E-0001', name: '홍길동' },
        { clientNumber: 'E2E-0002', name: '김영희' },
    ];
    const clients = [];
    for (const def of clientDefs) {
        const c = await prisma.client.upsert({
            where: { organizationId_clientNumber: { organizationId: org.id, clientNumber: def.clientNumber } },
            update: {},
            create: { organizationId: org.id, clientNumber: def.clientNumber, name: def.name, status: 'active' },
        });
        clients.push(c);
    }

    // 5) 출석부용 등록 명단 (leaf 사업에 이용자 2명)
    for (const c of clients) {
        await prisma.programEnrollment.upsert({
            where: { categoryId_clientId: { categoryId: leaf.id, clientId: c.id } },
            update: {},
            create: { organizationId: org.id, categoryId: leaf.id, clientId: c.id, registeredById: ADMIN_UID },
        });
    }

    console.log(
        `[seed] 완료 — org=${org.id} admin=${ADMIN_UID} employee=${EMPLOYEE_UID} ` +
        `nutritionist=${NUTRITIONIST_UID} leaf=${leaf.id} clients=${clients.length}`,
    );
}

main()
    .then(() => process.exit(0))
    .catch((err) => {
        console.error('[seed] 실패:', err);
        process.exit(1);
    });
