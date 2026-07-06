/**
 * users 미러 제거 마이그레이션 (2026-07-06, Phase A 배포 후 실행)
 *
 * 순서:
 *   1. Firestore users/{uid}.fcmToken → PG users.fcmToken 백필
 *   2. PG 멤버가 있는데 firstEmployeeRegisteredAt이 없는 Firestore 기관 문서 백필
 *      (배치 함수 3종이 이 필드로 "직원 존재"를 판별하므로 누락 시 알림톡 오발송)
 *   3. Firestore users 컬렉션 전체 삭제 (--delete-users 플래그를 줄 때만)
 *
 * 사용법:
 *   npx tsx scripts/migrateUsersMirrorRemoval.ts                # dry-run (변경 없음)
 *   npx tsx scripts/migrateUsersMirrorRemoval.ts --apply        # 1·2 백필 실행
 *   npx tsx scripts/migrateUsersMirrorRemoval.ts --apply --delete-users  # 백필 + users 삭제
 *
 * 필요 환경:
 *   GOOGLE_APPLICATION_CREDENTIALS — Firebase Admin 서비스 계정 키
 *   DATABASE_URL — 대상 PG (운영 반영 시 운영 URL. 실행 전 반드시 호스트 확인!)
 */
import { PrismaClient } from "@prisma/client";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const APPLY = process.argv.includes("--apply");
const DELETE_USERS = process.argv.includes("--delete-users");

async function run() {
    console.log(`=== users 미러 제거 마이그레이션 (${APPLY ? "APPLY" : "DRY-RUN"}) ===\n`);

    const prisma = new PrismaClient();
    try { initializeApp(); } catch { /* 이미 초기화 */ }
    const db = getFirestore();

    // ── 1. fcmToken 백필 ──────────────────────────────────────────
    const usersSnap = await db.collection("users").get();
    console.log(`Firestore users 문서: ${usersSnap.size}건`);

    let tokenBackfilled = 0;
    let tokenSkipped = 0;
    for (const doc of usersSnap.docs) {
        const fcmToken = doc.data().fcmToken as string | undefined;
        if (!fcmToken) { tokenSkipped++; continue; }

        const pgUser = await prisma.user.findUnique({ where: { id: doc.id }, select: { id: true, fcmToken: true } });
        if (!pgUser) { tokenSkipped++; continue; }
        if (pgUser.fcmToken) { tokenSkipped++; continue; } // 이미 새 경로로 저장됨 — 덮어쓰지 않음

        if (APPLY) {
            await prisma.user.update({ where: { id: doc.id }, data: { fcmToken } });
        }
        tokenBackfilled++;
    }
    console.log(`fcmToken 백필: ${tokenBackfilled}건 (스킵 ${tokenSkipped}건)\n`);

    // ── 2. firstEmployeeRegisteredAt 백필 (PG 멤버 수 기준) ────────
    const orgsSnap = await db.collection("organizations").where("status", "==", "approved").get();
    let stamped = 0;
    for (const orgDoc of orgsSnap.docs) {
        const data = orgDoc.data();
        if (data.firstEmployeeRegisteredAt) continue;

        const memberCount = await prisma.user.count({ where: { organizationId: orgDoc.id } });
        if (memberCount === 0) continue;

        // 정확한 최초 가입 시각은 유실됨 — 가장 오래된 PG 멤버의 createdAt을 사용
        const firstMember = await prisma.user.findFirst({
            where: { organizationId: orgDoc.id },
            orderBy: { createdAt: "asc" },
            select: { createdAt: true },
        });
        const firstAt = firstMember?.createdAt ?? new Date();

        if (APPLY) {
            await orgDoc.ref.update({ firstEmployeeRegisteredAt: Timestamp.fromDate(firstAt) });
        }
        console.log(`  스탬프: ${data.name ?? orgDoc.id} (멤버 ${memberCount}명, ${firstAt.toISOString()})`);
        stamped++;
    }
    console.log(`firstEmployeeRegisteredAt 백필: ${stamped}건\n`);

    // ── 3. users 컬렉션 삭제 ─────────────────────────────────────
    if (DELETE_USERS) {
        if (!APPLY) {
            console.log("users 삭제는 --apply와 함께 지정해야 실행됩니다.");
        } else {
            let deleted = 0;
            const docs = usersSnap.docs;
            for (let i = 0; i < docs.length; i += 400) {
                const batch = db.batch();
                docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
                await batch.commit();
                deleted += Math.min(400, docs.length - i);
            }
            console.log(`Firestore users 문서 삭제: ${deleted}건`);
        }
    } else {
        console.log("users 컬렉션은 유지됨 (--delete-users로 최종 삭제)");
    }

    await prisma.$disconnect();
    console.log("\n=== 완료 ===");
}

run().catch((err) => { console.error(err); process.exit(1); });
