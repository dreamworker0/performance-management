import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

async function run() {
    console.log("=== Firebase Auth 가입자 목록 및 Claims 조회 시작 ===\n");

    let app;
    try {
        app = initializeApp();
    } catch {
        // 이미 초기화된 경우
    }
    const auth = getAuth();

    try {
        const listUsersResult = await auth.listUsers(100);
        listUsersResult.users.forEach((userRecord) => {
            console.log(`👤 사용자: ${userRecord.displayName || '이름 없음'} (${userRecord.email})`);
            console.log(`   - UID: ${userRecord.uid}`);
            console.log(`   - Custom Claims: ${JSON.stringify(userRecord.customClaims || {})}`);
            console.log(`   - Provider: ${userRecord.providerData.map(p => p.providerId).join(', ')}`);
            console.log("──────────────────────────────────────────────────");
        });
        console.log(`\n🎉 총 ${listUsersResult.users.length}명의 사용자를 조회했습니다.`);
    } catch (error) {
        console.error("❌ 사용자 목록 조회 실패:", error);
    }
}

run().catch(console.error);
