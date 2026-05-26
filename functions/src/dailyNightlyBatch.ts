/**
 * dailyNightlyBatch — 매일 04:30(KST) 통합 야간 배치 작업
 *
 * 1. autoPurgeOrgs: soft-deleted 기관 30일 후 영구 삭제
 * 2. cleanupCertificateImages: 승인 후 30일 경과 기관 인증서 스토리지 삭제
 */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";

async function purgeOrgs(db: FirebaseFirestore.Firestore) {
    console.log("[Batch] Starting autoPurgeOrgs...");
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const deletedOrgsSnap = await db
        .collection("organizations")
        .where("status", "==", "deleted")
        .where("deletedAt", "<=", thirtyDaysAgo)
        .get();

    if (deletedOrgsSnap.empty) {
        console.log("No organizations to purge.");
        return;
    }

    let totalPurged = 0;
    for (const orgDoc of deletedOrgsSnap.docs) {
        const orgId = orgDoc.id;
        const orgName = (orgDoc.data().name as string) || orgId;

        try {
            const usersSnap = await db
                .collection("users")
                .where("organizationId", "==", orgId)
                .get();

            const batch = db.batch();
            usersSnap.docs.forEach((userDoc) => {
                batch.delete(userDoc.ref);
            });
            batch.delete(orgDoc.ref);
            await batch.commit();

            totalPurged++;
            console.log(`Purged org "${orgName}" (${orgId}) with ${usersSnap.size} users`);
        } catch (err: unknown) {
            console.error(`Failed to purge org "${orgName}" (${orgId}):`, (err as Error).message);
        }
    }
    console.log(`Auto-purge complete: ${totalPurged} organizations permanently deleted.`);
}

async function cleanupImages(db: FirebaseFirestore.Firestore, bucket: any) {
    console.log("[Batch] Starting cleanupCertificateImages...");
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

    const orgsSnap = await db
        .collection("organizations")
        .where("status", "==", "approved")
        .where("approvedAt", "<=", thirtyDaysAgo)
        .get();

    if (orgsSnap.empty) {
        console.log("No certificate images to clean up.");
        return;
    }

    let totalCleaned = 0;
    for (const orgDoc of orgsSnap.docs) {
        const orgId = orgDoc.id;
        const data = orgDoc.data();
        const imageUrl = data.uniqueNumberImageUrl as string;

        if (!imageUrl) continue;

        const orgName = (data.name as string) || orgId;

        try {
            const extensions = ["jpg", "pdf"];
            for (const ext of extensions) {
                const filePath = `organizations/${orgId}/uniqueNumberImage.${ext}`;
                const file = bucket.file(filePath);
                const [exists] = await file.exists();
                if (exists) {
                    await file.delete();
                    console.log(`Deleted: ${filePath}`);
                }
            }

            await orgDoc.ref.update({ uniqueNumberImageUrl: "" });
            totalCleaned++;
            console.log(`Cleaned certificate for "${orgName}" (${orgId})`);
        } catch (err: unknown) {
            console.error(`Failed to clean certificate for "${orgName}" (${orgId}):`, (err as Error).message);
        }
    }
    console.log(`Certificate cleanup complete: ${totalCleaned} images deleted.`);
}

export const dailyNightlyBatch = onSchedule(
    {
        schedule: "30 19 * * *", // UTC 19:30 = KST 04:30
        timeZone: "Asia/Seoul",
        retryCount: 1,
        memory: "512MiB",
        timeoutSeconds: 300,
    },
    async function () {
        const db = getFirestore();
        const bucket = getStorage().bucket();

        try {
            await purgeOrgs(db);
        } catch (e: unknown) {
            console.error("Error in purgeOrgs:", (e as Error).message);
        }

        try {
            await cleanupImages(db, bucket);
        } catch (e: unknown) {
            console.error("Error in cleanupImages:", (e as Error).message);
        }

        console.log("[Batch] dailyNightlyBatch completed.");
    }
);
