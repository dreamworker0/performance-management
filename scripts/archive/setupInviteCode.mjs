import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

async function run() {
    console.log("=== 기관 정보 및 김종원 님 정보 연동 스크립트 ===\n");
    
    let app;
    try {
        app = initializeApp();
    } catch {
        // 이미 초기화된 경우
    }
    const db = getFirestore();

    // 1. 이름이 '김종원'인 사용자 조회
    const usersSnap = await db.collection("users")
        .where("name", "==", "김종원")
        .get();

    if (usersSnap.empty) {
        console.error("❌ '김종원' 님의 사용자 계정을 찾을 수 없습니다.");
        return;
    }

    const userDoc = usersSnap.docs[0];
    const userData = userDoc.data();
    const userRef = db.collection("users").doc(userDoc.id);

    console.log(`👤 사용자 정보 발견: ${userData.name} (${userData.email}), 역할: ${userData.role}`);

    // 2. 전체 기관 목록 조회
    const orgsSnap = await db.collection("organizations").get();
    let orgId = userData.organizationId;
    let orgRef;

    if (orgsSnap.empty) {
        console.log("ℹ️ Firestore에 등록된 기관이 없습니다. 테스트 기관을 생성합니다...");
        
        // 새 기관 생성
        const newOrgRef = await db.collection("organizations").add({
            name: "김종원 테스트 사회복지시설",
            status: "approved",
            createdAt: new Date(),
            approvedAt: new Date(),
            inviteCode: "KJW777" // 테스트용 고정 초대코드
        });
        
        orgId = newOrgRef.id;
        orgRef = newOrgRef;
        console.log(`✅ 테스트 기관 생성 성공! ID: ${orgId}`);
    } else {
        console.log(`🏢 발견된 기관 목록 (${orgsSnap.size}개):`);
        orgsSnap.docs.forEach(doc => {
            const data = doc.data();
            console.log(`  - [${doc.id}] ${data.name || '이름 없음'} (초대코드: ${data.inviteCode || '없음'})`);
        });

        // 첫 번째 기관을 테스트용으로 지정하거나 기존 것을 유지
        if (!orgId) {
            orgId = orgsSnap.docs[0].id;
            console.log(`ℹ️ 김종원 님의 소속 기관이 없어 첫 번째 기관 [${orgId}]을 연결합니다.`);
        }
        orgRef = db.collection("organizations").doc(orgId);
    }

    // 3. 사용자의 organizationId 정보 갱신
    if (userData.organizationId !== orgId) {
        await userRef.update({ organizationId: orgId });
        console.log(`✅ 김종원 님의 사용자 문서에 소속 기관 ID [${orgId}] 연동 완료!`);
    } else {
        console.log(`ℹ️ 김종원 님은 이미 해당 기관 ID [${orgId}]에 정상 연동되어 있습니다.`);
    }

    // 4. 기관의 초대 코드 상태 확인 및 보완
    const orgSnap = await orgRef.get();
    const orgData = orgSnap.data() || {};
    
    if (!orgData.inviteCode || orgData.inviteCode === "------") {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
        let newCode = "";
        for (let i = 0; i < 6; i++) {
            newCode += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        await orgRef.update({ inviteCode: newCode });
        console.log(`🎉 기관 초대 코드 자동 생성 및 주입 완료! -> ${newCode}`);
        orgData.inviteCode = newCode;
    } else {
        console.log(`ℹ️ 현재 기관의 유효 초대 코드: ${orgData.inviteCode}`);
    }

    console.log(`\n🎉 모든 연동 설정 완료!`);
    console.log(`👉 연동된 기관: ${orgData.name || '테스트 기관'}`);
    console.log(`👉 초대 코드: ${orgData.inviteCode}`);
    console.log(`👉 초대 링크: https://performance-management-e52ed.web.app?code=${orgData.inviteCode}`);
}

run().catch(console.error);
