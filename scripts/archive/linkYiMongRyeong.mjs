import { PrismaClient } from "@prisma/client";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

async function run() {
    console.log("=== [이몽룡 계정 RDB & Firestore 기관 연동 시작] ===\n");

    const prisma = new PrismaClient();
    
    let app;
    try {
        app = initializeApp();
    } catch {
        // 이미 초기화된 경우
    }
    const db = getFirestore();

    const targetEmail = "tester@socialprism.co.kr";
    const targetName = "이몽룡";
    const orgId = "cmphuqfo30000phuaxrzz0knf"; // 테스트 사회복지관

    // 1. PostgreSQL RDB에 이몽룡 님 연동
    const rdbUser = await prisma.user.findUnique({
        where: { email: targetEmail }
    });

    if (!rdbUser) {
        console.log(`ℹ️ PostgreSQL RDB에 [${targetEmail}] 사용자가 없습니다. 새로 생성합니다...`);
        const { getAuth } = await import("firebase-admin/auth");
        const authAdmin = getAuth();
        try {
            const userRecord = await authAdmin.getUserByEmail(targetEmail);
            await prisma.user.create({
                data: {
                    id: userRecord.uid,
                    email: targetEmail,
                    name: targetName,
                    role: "admin", // 관리자 권한으로 연동
                    organizationId: orgId
                }
            });
            console.log(`✅ PostgreSQL RDB User 생성 및 기관 ID [${orgId}] 연동 완료!`);
        } catch (e) {
            console.error("❌ Firebase Auth에서 이몽룡 님을 찾을 수 없어 RDB 생성이 불가능합니다:", e);
        }
    } else {
        await prisma.user.update({
            where: { id: rdbUser.id },
            data: {
                organizationId: orgId,
                role: "admin" // 관리자 권한으로 설정
            }
        });
        console.log(`✅ PostgreSQL RDB 이몽룡 님 기관 ID [${orgId}] 및 역할(admin) 업데이트 완료!`);
    }

    // 2. NoSQL Firestore에 이몽룡 님 연동
    const usersSnap = await db.collection("users")
        .where("email", "==", targetEmail)
        .get();

    if (usersSnap.empty) {
        console.log(`ℹ️ Firestore에 [${targetEmail}] 사용자가 없습니다. Auth 계정에서 검색해 생성합니다...`);
        const { getAuth } = await import("firebase-admin/auth");
        const authAdmin = getAuth();
        try {
            const userRecord = await authAdmin.getUserByEmail(targetEmail);
            await db.collection("users").doc(userRecord.uid).set({
                id: userRecord.uid,
                name: targetName,
                email: targetEmail,
                role: "admin",
                organizationId: orgId,
                status: "active",
                createdAt: new Date()
            });
            console.log(`✅ Firestore users 컬렉션에 이몽룡 님 연동 데이터 생성 완료!`);
        } catch (authErr) {
            console.error(`❌ Firebase Auth 검색 실패:`, authErr);
        }
    } else {
        const userDoc = usersSnap.docs[0];
        await db.collection("users").doc(userDoc.id).update({
            organizationId: orgId,
            role: "admin"
        });
        console.log(`✅ Firestore 이몽룡 님 문서 소속 기관 [${orgId}] 및 역할(admin)로 동기화 완료!`);
    }

    console.log(`\n🎉 이몽룡 님이 [테스트 사회복지관] (ID: ${orgId}) 소속 관리자로 완벽하게 동기화 연동 완료되었습니다!`);
    
    await prisma.$disconnect();
}

run().catch(console.error);
