import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import fs from "fs";

async function run() {
    console.log("=== [Firestore <-> PostgreSQL RDB] 정합성 및 동기화 정비 시작 ===\n");

    let app;
    try {
        const serviceAccountPath = fs.existsSync("./firebase-service-account.json")
            ? "./firebase-service-account.json"
            : "./api/firebase-service-account.json";
        const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, "utf8"));
        app = initializeApp({
            credential: cert(serviceAccount)
        });
        console.log(`ℹ️ [Firebase Admin SDK] 프로젝트 [${serviceAccount.project_id}]로 명시적 초기화 완료!`);
    } catch {
        try {
            app = initializeApp();
        } catch {}
    }
    const db = getFirestore();

    // RDB에서 확인한 실제 데이터 명세
    // (과거에 빈 중복 기관 cmpkms8qk000045oqm4vxqolt 를 가리키던 버그가 있어 정본으로 교정)
    const orgId = "cmphuqfo30000phuaxrzz0knf";
    const inviteCode = "TEST01";
    const superAdminEmail = "ehsheh@gmail.com";
    const superAdminName = "김종원";

    // 1. Firestore의 organizations 컬렉션에 cmphuqfo30000phuaxrzz0knf 문서가 있는지 확인하고, 없으면 생성
    const orgRef = db.collection("organizations").doc(orgId);
    const orgSnap = await orgRef.get();

    if (!orgSnap.exists) {
        console.log(`🏢 Firestore에 RDB와 매칭되는 기관 ID [${orgId}] 문서가 없습니다. 새로 생성합니다...`);
        await orgRef.set({
            name: "테스트 사회복지관",
            status: "approved",
            createdAt: new Date(),
            approvedAt: new Date(),
            inviteCode: inviteCode
        });
        console.log(`✅ Firestore 기관 문서 생성 완료!`);
    } else {
        console.log(`🏢 Firestore에 이미 기관 ID [${orgId}] 문서가 존재합니다.`);
        const data = orgSnap.data() || {};
        if (data.inviteCode !== inviteCode) {
            await orgRef.update({ inviteCode: inviteCode });
            console.log(`✅ Firestore 기관 초대 코드를 [${inviteCode}]로 업데이트 완료!`);
        }
    }

    // 2. Firestore의 users 컬렉션에 김종원 님 계정 동기화
    const usersSnap = await db.collection("users")
        .where("email", "==", superAdminEmail)
        .get();

    if (usersSnap.empty) {
        console.log(`❌ Firestore users 컬렉션에 [${superAdminEmail}] 사용자가 없습니다. Auth 계정에서 검색해 생성합니다...`);
        const { getAuth } = await import("firebase-admin/auth");
        const authAdmin = getAuth();
        try {
            const userRecord = await authAdmin.getUserByEmail(superAdminEmail);
            console.log(`👤 Firebase Auth 사용자 식별 완료. UID: ${userRecord.uid}`);
            
            await db.collection("users").doc(userRecord.uid).set({
                id: userRecord.uid,
                name: superAdminName,
                email: superAdminEmail,
                role: "superAdmin",
                organizationId: orgId,
                status: "active",
                createdAt: new Date()
            });
            console.log(`✅ Firestore users 컬렉션에 김종원 님 연동 데이터 생성 완료!`);
        } catch (authErr) {
            console.error(`❌ Firebase Auth 검색 실패:`, authErr);
        }
    } else {
        const userDoc = usersSnap.docs[0];
        console.log(`👤 Firestore 김종원 님 문서 식별 완료. UID: ${userDoc.id}`);
        const userData = userDoc.data();
        if (userData.organizationId !== orgId || userData.role !== "superAdmin") {
            await db.collection("users").doc(userDoc.id).update({
                organizationId: orgId,
                role: "superAdmin"
            });
            console.log(`✅ Firestore 김종원 님 문서를 RDB 기관 [${orgId}] 및 역할(superAdmin)로 동기화 갱신 완료!`);
        } else {
            console.log(`ℹ️ Firestore 김종원 님 데이터는 이미 정상 연동 상태입니다.`);
        }

        // Firebase Auth Custom Claims 강제 동기화 (가장 중요)
        const { getAuth } = await import("firebase-admin/auth");
        const authAdmin = getAuth();
        await authAdmin.setCustomUserClaims(userDoc.id, { role: "superAdmin", orgId: orgId });
        console.log(`✅ Firebase Auth Custom Claims (orgId=${orgId}) 강제 동기화 완료!`);
    }

    // 3. 김대호 님(socialprism.kim@gmail.com)의 중복/모순 가입 상태 청소 (가입 409 Conflict 및 로그인 403 무한 루프 해소)
    console.log(`\n🧹 김대호 님 (socialprism.kim@gmail.com)의 정합성 락 해제를 위한 Firestore/Claims 전체 순회 초기화 시작...`);
    const targetEmail = "socialprism.kim@gmail.com";
    
    const { getAuth } = await import("firebase-admin/auth");
    const authAdmin = getAuth();

    // Firestore 전체 순회 매칭
    const allUsersSnap = await db.collection("users").get();
    let foundFirestore = false;
    for (const doc of allUsersSnap.docs) {
        const data = doc.data() || {};
        if (data.email && data.email.toLowerCase() === targetEmail.toLowerCase()) {
            console.log(`🗑️ 필터링 매칭 성공! 김대호 님 Firestore user 문서 삭제 중 (UID: ${doc.id})`);
            await db.collection("users").doc(doc.id).delete();
            foundFirestore = true;
            try {
                await authAdmin.setCustomUserClaims(doc.id, null);
                console.log(`✅ 김대호 님 Firebase Auth Custom Claims 초기화 완료!`);
            } catch (authErr) {
                console.warn(`Claims 초기화 경고:`, authErr);
            }
        }
    }
    if (!foundFirestore) {
        console.log(`ℹ️ Firestore users 컬렉션에서 김대호 님의 이메일 매칭 문서를 찾지 못했습니다.`);
    }

    // Auth 전체 순회 매칭
    try {
        let pageToken;
        let foundAuth = false;
        do {
            const listUsersResult = await authAdmin.listUsers(1000, pageToken);
            for (const userRecord of listUsersResult.users) {
                if (userRecord.email && userRecord.email.toLowerCase() === targetEmail.toLowerCase()) {
                    console.log(`👤 Auth 매칭 성공! UID: ${userRecord.uid}`);
                    await authAdmin.setCustomUserClaims(userRecord.uid, null);
                    console.log(`✅ 김대호 님 Firebase Auth Custom Claims 초기화 완료!`);
                    foundAuth = true;
                }
            }
            pageToken = listUsersResult.pageToken;
        } while (pageToken);
        if (!foundAuth) {
            console.log(`ℹ️ Firebase Auth 서비스에서 김대호 님의 이메일 매칭 계정을 찾지 못했습니다.`);
        }
    } catch (authListErr) {
        console.error(`❌ Auth 전체 순회 중 에러 발생:`, authListErr);
    }

    console.log(`\n🎉 [Firestore <-> PostgreSQL RDB] 모든 데이터가 [${orgId}] (초대코드: ${inviteCode}) 기준으로 완벽하게 싱크로 및 정비되었습니다!`);
}

run().catch(console.error);
