/**
 * dailyNightlyBatch — 매일 04:30(KST) 통합 야간 배치 작업
 *
 * - cleanupCertificateImages: 승인 후 30일 경과 기관 인증서 스토리지 삭제
 *   여기서는 Storage 파일과 Firestore 미러만 비운다. 정본 PG 의 Organization.uniqueNumberImageUrl 은
 *   Cloud Run 보관 기한 정리(retentionService, 04:40)가 같은 30일 기준으로 비운다 — Functions 는 PG 에 닿지 않는다.
 *
 * 예전에는 autoPurgeOrgs(삭제 30일 지난 기관의 Firestore 문서 삭제)도 여기서 했다.
 * 그 작업은 PostgreSQL 에 닿지 않아 이용자·실적이 그대로 남았고 하위 컬렉션도 남겼다.
 * 2026-10-05부터 Cloud Run 보관 기한 정리(api/src/services/retentionService.ts, Cloud Scheduler
 * 가 매일 호출)가 기관 데이터 전체를 파기하면서 Firestore 문서까지 지운다 — 그래서 뺐다.
 */
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onSchedule } from "firebase-functions/v2/scheduler";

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
        // timeZone 기준으로 읽힌다 — KST 04:30. (예전 "30 19 * * *"은 UTC로 적었지만 KST 19:30에 돌았다)
        schedule: "30 4 * * *",
        timeZone: "Asia/Seoul",
        retryCount: 1,
        memory: "512MiB",
        timeoutSeconds: 300,
    },
    async function () {
        const db = getFirestore();
        const bucket = getStorage().bucket();

        try {
            await cleanupImages(db, bucket);
        } catch (e: unknown) {
            console.error("Error in cleanupImages:", (e as Error).message);
        }

        console.log("[Batch] dailyNightlyBatch completed.");
    }
);
