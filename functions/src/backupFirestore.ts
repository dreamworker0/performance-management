/**
 * backupFirestore — 매일 새벽 3시(KST) Firestore 자동 백업
 *
 * 백업 실패는 재해 복구의 전제가 무너지는 사건이므로 조용히 넘기지 않는다.
 * 실패 시 (1) Sentry 캡처 (2) 전용 Discord 경보 (3) 에러 재던지기로
 * 재시도(retryCount:1)와 Cloud Monitoring 경보가 걸리게 한다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineString } from "firebase-functions/params";
import { sendDiscordAlert } from "./discord";
import { captureError } from "./sentry";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const firestoreAdmin = require("@google-cloud/firestore");

// 백업 버킷명. 이 프로젝트의 실제 기본 버킷은 `<project>.firebasestorage.app`이다
// (레거시 `<project>.appspot.com` 버킷은 존재하지 않음). 기본값을 실제 버킷으로 두어
// 비대화식 `firebase deploy`에서 값 누락으로 실패하지 않도록 한다. 다른 버킷을 쓰려면
// BACKUP_BUCKET env로 override한다.
const backupBucketParam = defineString("BACKUP_BUCKET", {
    default: "performance-management-e52ed.firebasestorage.app",
});

/**
 * 백업 대상 GCS 버킷명을 결정한다.
 * - override(BACKUP_BUCKET)가 있으면 gs:// 접두사·경로를 제거하고 버킷명만 사용.
 * - 없으면 신규 기본 버킷명(`<project>.firebasestorage.app`)으로 폴백.
 */
export function resolveBackupBucket(projectId: string | undefined, override?: string): string {
    const bucket = (override ?? "").trim();
    if (bucket) {
        return bucket.replace(/^gs:\/\//, "").split("/")[0]!;
    }
    return `${projectId}.firebasestorage.app`;
}

interface FirestoreAdminClientLike {
    databasePath(projectId: string, database: string): string;
    exportDocuments(req: {
        name: string;
        outputUriPrefix: string;
        collectionIds: string[];
    }): Promise<[{ name?: string | null }]>;
}

export interface BackupDeps {
    createClient?: () => FirestoreAdminClientLike;
    now?: () => Date;
}

/**
 * 실제 백업 로직 — onSchedule 래퍼와 분리해 단위 테스트가 가능하도록 의존성을 주입받는다.
 */
export async function runFirestoreBackup(deps: BackupDeps = {}): Promise<void> {
    const projectId = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
    const bucketName = resolveBackupBucket(projectId, backupBucketParam.value());
    const outputRoot = `gs://${bucketName}/backups/firestore`;

    const now = deps.now ? deps.now() : new Date();
    const dateStr = now.toISOString().split("T")[0];
    const outputUri = `${outputRoot}/${dateStr}`;

    try {
        const client = deps.createClient
            ? deps.createClient()
            : (new firestoreAdmin.v1.FirestoreAdminClient() as FirestoreAdminClientLike);
        const databaseName = client.databasePath(projectId ?? "", "(default)");

        const [response] = await client.exportDocuments({
            name: databaseName,
            outputUriPrefix: outputUri,
            collectionIds: [],
        });

        console.log(`Firestore backup started: ${outputUri}`);
        console.log(`Operation: ${response.name}`);
    } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        console.error("Firestore backup failed:", message);

        // 1) Sentry 캡처 (전용 Discord 경보를 아래서 직접 보내므로 piggyback Discord는 끔)
        captureError(err, { fn: "backupFirestore", outputUri }, { discord: false });
        // 2) Sentry DSN 미설정 환경에서도 보장되는 전용 Discord 경보
        await sendDiscordAlert({
            title: "🚨 Firestore 자동 백업 실패",
            description:
                `백업이 실패했습니다. 즉시 수동 백업/점검이 필요합니다.\n\n` +
                `**대상:** \`${outputUri}\`\n**오류:** ${message}`,
        });
        // 3) 함수를 실패로 표시 → 재시도(retryCount:1)·Cloud Monitoring 경보
        throw err instanceof Error ? err : new Error(message);
    }
}

export const backupFirestore = onSchedule(
    {
        schedule: "0 18 * * *", // UTC 18:00 = KST 03:00
        timeZone: "Asia/Seoul",
        retryCount: 1,
    },
    async function () {
        await runFirestoreBackup();
    }
);
