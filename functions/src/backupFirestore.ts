/**
 * backupFirestore — 매일 새벽 3시(KST) Firestore 자동 백업
 *
 * 백업 실패는 재해 복구의 전제가 무너지는 사건이므로 조용히 넘기지 않는다.
 * 실패 시 (1) Sentry 캡처 (2) 전용 Discord 경보 (3) 에러 재던지기로
 * 재시도(retryCount:1)와 Cloud Monitoring 경보가 걸리게 한다.
 */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { sendDiscordAlert } from "./discord";
import { captureError } from "./sentry";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const firestoreAdmin = require("@google-cloud/firestore");

// 백업 버킷명은 런타임 env(BACKUP_BUCKET)로 override할 수 있고, 없으면 이 프로젝트의
// 실제 기본 버킷 `<project>.firebasestorage.app`으로 폴백한다(레거시 .appspot.com 버킷은
// 존재하지 않음). firebase params(defineString) 대신 평범한 process.env를 쓰는 이유:
// defineString은 비대화식 `firebase deploy`에서 값이 없으면(기본값이 있어도) 배포를
// 막는 경우가 있어, 배포 요건을 만들지 않는 순수 env 접근으로 둔다.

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
    const bucketName = resolveBackupBucket(projectId, process.env.BACKUP_BUCKET);
    const outputRoot = `gs://${bucketName}/backups/firestore`;

    // 경로를 날짜만으로 두면 같은 날 재실행·retryCount 재시도가 동일 경로에 충돌해
    // "Path already exists"(INVALID_ARGUMENT)로 실패한다. 날짜 폴더 아래 시각 하위 경로로
    // 실행마다 고유하게 만든다(복구는 해당 날짜 폴더에서 최신 시각 폴더를 고른다).
    const iso = (deps.now ? deps.now() : new Date()).toISOString();
    const dateStr = iso.split("T")[0]; // 2026-07-03
    const timeStr = iso.split("T")[1].slice(0, 8).replace(/:/g, "-"); // 09-36-32
    const outputUri = `${outputRoot}/${dateStr}/${timeStr}`;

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
