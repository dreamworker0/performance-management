import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

async function run() {
    console.log("=== Firebase Auth Custom Claims 강제 주입 및 토큰 활성화 시작 ===\n");

    let app;
    try {
        app = initializeApp();
    } catch {
        // 이미 초기화된 경우
    }
    const auth = getAuth();

    const orgId = "cmphuqfo30000phuaxrzz0knf"; // 테스트 사회복지관 ID

    // 1. 김종원 님 Custom Claims 세팅
    const kjwEmail = "ehsheh@gmail.com";
    try {
        const kjwUser = await auth.getUserByEmail(kjwEmail);
        await auth.setCustomUserClaims(kjwUser.uid, {
            role: "superAdmin",
            orgId: orgId
        });
        console.log(`✅ [김종원 님] (UID: ${kjwUser.uid}) 토큰 권한 주입 완료! -> { role: 'superAdmin', orgId: '${orgId}' }`);
    } catch (e) {
        console.error(`❌ [김종원 님] Auth 조회 실패:`, e);
    }

    // 2. 이몽룡 님 Custom Claims 세팅
    const lmrEmail = "tester@socialprism.co.kr";
    try {
        const lmrUser = await auth.getUserByEmail(lmrEmail);
        await auth.setCustomUserClaims(lmrUser.uid, {
            role: "admin",
            orgId: orgId
        });
        console.log(`✅ [이몽룡 님] (UID: ${lmrUser.uid}) 토큰 권한 주입 완료! -> { role: 'admin', orgId: '${orgId}' }`);
    } catch (e) {
        console.error(`❌ [이몽룡 님] Auth 조회 실패:`, e);
    }

    console.log(`\n🎉 모든 Firebase Auth 토큰 권한 활성화가 성공적으로 완료되었습니다!`);
}

run().catch(console.error);
