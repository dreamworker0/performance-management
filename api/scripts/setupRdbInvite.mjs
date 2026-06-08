import { PrismaClient } from "@prisma/client";

async function run() {
    const prisma = new PrismaClient();
    console.log("=== [PostgreSQL RDB] 김종원 님 세션 및 기관 연동 스크립트 ===\n");

    // 1. PostgreSQL User 테이블에서 김종원 님 조회
    const user = await prisma.user.findFirst({
        where: {
            OR: [
                { name: "김종원" },
                { email: "ehsheh@gmail.com" }
            ]
        }
    });

    if (!user) {
        console.error("❌ PostgreSQL RDB User 테이블에서 김종원 님을 찾을 수 없습니다.");
        await prisma.$disconnect();
        return;
    }

    console.log(`👤 RDB 사용자 정보 발견: ${user.name} (${user.email}), 역할: ${user.role}`);
    console.log(`🏢 현재 등록된 소속 기관 ID: [${user.organizationId || '없음'}]`);

    // 2. 전체 기관 목록 조회
    const orgs = await prisma.organization.findMany();
    let orgId = user.organizationId;
    let org;

    if (orgs.length === 0) {
        console.log("ℹ️ RDB에 등록된 기관이 없습니다. 테스트 기관을 생성합니다...");
        // 새 기관 생성
        org = await prisma.organization.create({
            data: {
                name: "김종원 테스트 사회복지시설",
                code: "KJW777"
            }
        });
        orgId = org.id;
        console.log(`✅ RDB 테스트 기관 생성 완료! ID: ${orgId}`);
    } else {
        console.log(`🏢 RDB 등록 기관 목록 (${orgs.length}개):`);
        orgs.forEach(o => {
            console.log(`  - [${o.id}] ${o.name} (초대코드: ${o.code})`);
        });

        if (!orgId) {
            // 가장 첫 번째 기관을 연동하거나 새로 생성
            orgId = orgs[0].id;
            org = orgs[0];
            console.log(`ℹ️ 소속 기관 ID가 없어 첫 번째 기관 [${orgId}]을 연동합니다.`);
        } else {
            org = orgs.find(o => o.id === orgId);
        }
    }

    // 3. PostgreSQL User 테이블 정보 업데이트
    await prisma.user.update({
        where: { id: user.id },
        data: {
            organizationId: orgId,
            role: "superAdmin"
        }
    });
    console.log(`✅ RDB User 테이블에 소속 기관 ID [${orgId}] 및 역할(superAdmin) 동기화 완료!`);

    // 4. 기관의 초대코드가 빈 값인 경우 보완
    if (!org.code || org.code === "------") {
        const newCode = "KJW777";
        org = await prisma.organization.update({
            where: { id: org.id },
            data: { code: newCode }
        });
        console.log(`🎉 RDB 기관 초대 코드가 성공적으로 주입되었습니다! -> ${newCode}`);
    } else {
        console.log(`ℹ️ RDB 기관 초대 코드 상태: ${org.code}`);
    }

    console.log(`\n🎉 모든 PostgreSQL RDB 데이터 연동 및 정합성 조치 완료!`);
    console.log(`👉 연동된 RDB 기관명: ${org.name}`);
    console.log(`👉 초대 코드: ${org.code}`);
    console.log(`👉 초대 링크: https://performance-management-e52ed.web.app?code=${org.code}`);

    await prisma.$disconnect();
}

run().catch(console.error);
