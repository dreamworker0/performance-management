/**
 * apiHealthCheck — 외부 API 헬스 체크 (슈퍼관리자 전용)
 *
 * 외부 API에 가벼운 핑을 병렬로 보내 상태를 확인한다.
 * 대시보드에서 신호등(🟢/🟡/🔴)으로 시각화하기 위한 데이터를 반환한다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { defineString } from "firebase-functions/params";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import { log, assertSuperAdmin } from "./helpers";

const HOLIDAY_API_KEY = defineString("HOLIDAY_API_KEY");
const geminiApiKey = defineString("GEMINI_API_KEY");

/** 단일 API 핑 결과 */
interface ApiHealthResult {
    name: string;
    displayName: string;
    status: "ok" | "degraded" | "error";
    latencyMs: number;
    error?: string;
    checkedAt: string;
}

/** 지연 기준 (ms) */
const DEGRADED_THRESHOLD_MS = 3000;
const PING_TIMEOUT_MS = 5000;

/**
 * 응답 시간과 성공 여부로 status 판정
 */
function judgeStatus(ok: boolean, latencyMs: number): "ok" | "degraded" | "error" {
    if (!ok) return "error";
    if (latencyMs >= DEGRADED_THRESHOLD_MS) return "degraded";
    return "ok";
}

/**
 * 단일 API 핑 실행 래퍼
 */
async function pingApi(
    name: string,
    displayName: string,
    fn: () => Promise<void>
): Promise<ApiHealthResult> {
    const start = Date.now();
    try {
        await fn();
        const latencyMs = Date.now() - start;
        return {
            name,
            displayName,
            status: judgeStatus(true, latencyMs),
            latencyMs,
            checkedAt: new Date().toISOString(),
        };
    } catch (err: unknown) {
        const latencyMs = Date.now() - start;
        const errorMsg = (err as Error).message || "Unknown error";
        return {
            name,
            displayName,
            status: "error",
            latencyMs,
            error: errorMsg.substring(0, 200),
            checkedAt: new Date().toISOString(),
        };
    }
}

/** Gemini API 핑 — models.list() 조회 (토큰 비용 없음) */
async function pingGemini(): Promise<void> {
    const apiKey = geminiApiKey.value();
    if (!apiKey) throw new Error("GEMINI_API_KEY 미설정");

    // REST API로 모델 목록 조회 (SDK의 models.list()보다 가벼움)
    const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=1`,
        { signal: AbortSignal.timeout(PING_TIMEOUT_MS) }
    );

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }
}

/** 공공데이터포털 API 핑 — 올해 공휴일 1건만 조회 */
async function pingHoliday(): Promise<void> {
    const apiKey = HOLIDAY_API_KEY.value();
    if (!apiKey) throw new Error("HOLIDAY_API_KEY 미설정");

    const year = new Date().getFullYear();
    const url =
        `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo` +
        `?serviceKey=${apiKey}&solYear=${year}&numOfRows=1&_type=json`;

    const response = await fetch(url, {
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
    }

    // JSON 파싱 가능 여부도 확인
    const text = await response.text();
    try {
        JSON.parse(text);
    } catch {
        throw new Error("JSON 파싱 실패 (XML 응답 등)");
    }
}

/** 알림톡 프록시(Cafe24) 핑 */
async function pingAlimtalk(): Promise<void> {
    const proxyUrl = process.env.ALIMTALK_PROXY_URL;
    if (!proxyUrl) throw new Error("ALIMTALK_PROXY_URL 미설정");

    const response = await fetch(proxyUrl, {
        method: "HEAD",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    // 405(Method Not Allowed)도 서버가 살아있다는 의미이므로 OK 처리
    if (!response.ok && response.status !== 405) {
        throw new Error(`HTTP ${response.status}`);
    }
}

const discordWebhookUrl = defineString("DISCORD_WEBHOOK_URL", { default: "" });

/** Discord Webhook 핑 */
async function pingDiscord(): Promise<void> {
    const webhookUrl = discordWebhookUrl.value();
    if (!webhookUrl) throw new Error("DISCORD_WEBHOOK_URL 미설정");

    const response = await fetch(webhookUrl, {
        method: "HEAD",
        signal: AbortSignal.timeout(PING_TIMEOUT_MS),
    });

    // 405도 OK 처리
    if (!response.ok && response.status !== 405) {
        throw new Error(`HTTP ${response.status}`);
    }
}

/** Firestore 핑 — 간단한 문서 read/write 테스트 */
async function pingFirestore(): Promise<void> {
    const db = getFirestore();
    const ref = db.collection("_health").doc("ping");
    await ref.set({ lastPing: new Date().toISOString() }, { merge: true });
    await ref.get();
}

/** Firebase Auth 핑 — 사용자 1명 조회 */
async function pingAuth(): Promise<void> {
    const auth = getAuth();
    await auth.listUsers(1);
}

/**
 * Cloud Storage 핑 — 객체 목록 1건 조회
 *
 * 버킷 메타데이터(getMetadata)는 storage.buckets.get이 필요한데, 함수 실행 SA는
 * roles/storage.objectAdmin(객체 권한)만 있어 기능은 멀쩡해도 점검만 403이 났다(2026-10-16).
 * 실제 기능(배치 정리·OCR)과 같은 객체 권한으로 확인한다. 버킷이 없으면 여기서도 실패한다.
 */
async function pingStorage(): Promise<void> {
    const bucket = getStorage().bucket();
    await bucket.getFiles({ prefix: "_health/", maxResults: 1, autoPaginate: false });
}

/** 스케줄러 heartbeat 상태 체크 */
interface SchedulerHealthResult {
    name: string;
    displayName: string;
    status: "ok" | "degraded" | "error";
    lastRun: string | null;
    expectedIntervalMs: number;
}

// 하트비트로 감시할 스케줄러. 유일했던 syncHolidays(공휴일 동기화)는 2026-10-16 폐기했다 —
// 남겨 두면 32일 뒤 "동기화 멈춤" 경보가 난다. 새 스케줄러를 붙일 때 여기에 넣는다.
const SCHEDULER_CONFIG: { name: string; displayName: string; expectedIntervalMs: number }[] = [];

async function checkSchedulerHealth(): Promise<SchedulerHealthResult[]> {
    const db = getFirestore();
    const results: SchedulerHealthResult[] = [];

    for (const cfg of SCHEDULER_CONFIG) {
        try {
            const doc = await db.collection("_health").doc(cfg.name).get();
            const data = doc.data();
            const lastRun = data?.lastRun?.toDate?.() || data?.lastRun;

            if (!lastRun) {
                results.push({
                    ...cfg,
                    status: "degraded",
                    lastRun: null,
                });
                continue;
            }

            const elapsed = Date.now() - new Date(lastRun).getTime();
            results.push({
                ...cfg,
                status: elapsed > cfg.expectedIntervalMs ? "error" : "ok",
                lastRun: new Date(lastRun).toISOString(),
            });
        } catch {
            results.push({
                ...cfg,
                status: "error",
                lastRun: null,
            });
        }
    }

    return results;
}

export const apiHealthCheck = onCall(
    {
        region: "asia-northeast3",
        timeoutSeconds: 60,
        memory: "256MiB",
        enforceAppCheck: false,
        cors: true,
    },
    async (request) => {
        // 슈퍼관리자 권한 확인 (토큰 클레임 + 최신 클레임 재조회)
        await assertSuperAdmin(request);

        log("INFO", "apiHealthCheck", "헬스 체크 시작", { uid: request.auth!.uid });

        // 외부 API 병렬 핑
        const externalResults = await Promise.all([
            pingApi("gemini", "Gemini AI", pingGemini),
            pingApi("holiday", "공공데이터포털", pingHoliday),
            pingApi("alimtalk", "알림톡 (Cafe24)", pingAlimtalk),
            pingApi("discord", "Discord", pingDiscord),
        ]);

        // 내부 서비스 핑 (병렬)
        const [firestoreResult, authResult, storageResult] = await Promise.all([
            pingApi("firestore", "Firestore DB", pingFirestore),
            pingApi("auth", "Firebase Auth", pingAuth),
            pingApi("storage", "Cloud Storage", pingStorage),
        ]);

        // 스케줄러 heartbeat 상태
        const schedulerResults: ApiHealthResult[] = [];
        try {
            const schedulerStatuses = await checkSchedulerHealth();
            for (const s of schedulerStatuses) {
                const elapsed = s.lastRun
                    ? Math.round((Date.now() - new Date(s.lastRun).getTime()) / 60000)
                    : null;
                schedulerResults.push({
                    name: s.name,
                    displayName: s.displayName,
                    status: s.status,
                    latencyMs: 0,
                    error: s.status !== "ok"
                        ? (elapsed !== null ? `${elapsed}분 전 마지막 실행` : "실행 기록 없음")
                        : undefined,
                    checkedAt: new Date().toISOString(),
                });
            }
        } catch {
            // 스케줄러 체크 실패 시 무시
        }

        const internalResults = [firestoreResult, authResult, storageResult, ...schedulerResults];
        const allResults = [...externalResults, ...internalResults];

        const errorCount = allResults.filter(r => r.status === "error").length;
        const degradedCount = allResults.filter(r => r.status === "degraded").length;

        log("INFO", "apiHealthCheck", "헬스 체크 완료", {
            total: allResults.length,
            ok: allResults.length - errorCount - degradedCount,
            degraded: degradedCount,
            error: errorCount,
        });

        return {
            results: externalResults,
            internalResults,
        };
    }
);
