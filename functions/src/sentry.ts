/**
 * sentry.ts — Cloud Functions Sentry 초기화
 *
 * @sentry/node로 서버사이드 에러를 수집한다.
 * 프론트엔드와 같은 Sentry 프로젝트를 사용하되,
 * environment: 'cloud-functions' 태그로 구분한다.
 *
 * release·environment·샘플링은 프론트(src/lib/sentry.ts)·API(api/src/lib/sentry.ts)와
 * 같이 환경변수로 받는다. 하드코딩이던 때는 어느 배포본에서 난 에러인지 알 수 없었다.
 *
 * 테스트 환경(NODE_ENV=test)에서는 Sentry를 초기화하지 않고
 * captureError/flushSentry는 noop으로 동작한다.
 */

const DSN = process.env.SENTRY_DSN_FUNCTIONS || "";
const IS_TEST = process.env.NODE_ENV === "test";

// 손으로 쓴 인터페이스는 SDK 시그니처가 바뀌어도 컴파일이 통과해버린다 — 실제 타입을 쓴다.
type SentryNode = typeof import("@sentry/node");

let _sentry: SentryNode | null = null;
let _sentryInitialized = false;

function getSentry(): SentryNode | null {
    if (_sentryInitialized) return _sentry;
    _sentryInitialized = true;

    if (DSN && !IS_TEST) {
        try {
            // eslint-disable-next-line @typescript-eslint/no-var-requires
            _sentry = require("@sentry/node") as SentryNode;
            _sentry?.init({
                dsn: DSN,
                // 프론트와 같은 프로젝트를 쓰므로 런타임 구분 태그가 기본값이다.
                environment: process.env.SENTRY_ENVIRONMENT || "cloud-functions",
                // 배포 워크플로가 functions/.env에 커밋 SHA를 새긴다(.github/workflows/deploy.yml).
                release: process.env.SENTRY_RELEASE || undefined,
                // 프론트·API와 같은 정책. 비용이 문제가 되면 SENTRY_TRACES_SAMPLE_RATE=0으로 끈다.
                tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "0.1"),
            });
        } catch {
            // @sentry/node 로드 실패 시 무시
        }
    }
    return _sentry;
}

import { sendDiscordAlert } from "./discord";

/**
 * Sentry에 에러를 전송한다.
 * DSN이 설정되지 않거나 테스트 환경이면 아무것도 하지 않는다.
 */
export function captureError(
    error: unknown,
    context: Record<string, unknown> = {},
    opts: { discord?: boolean } = {},
): void {
    const sentry = getSentry();
    if (!sentry) return;
    
    let errorMessage = "Unknown Error";

    if (error instanceof Error) {
        errorMessage = error.message;
        sentry.captureException(error, { extra: context });
    } else {
        errorMessage = String(error);
        sentry.captureMessage(errorMessage, {
            level: "error",
            extra: context,
        });
    }

    // 전용 Discord 경보를 직접 보내는 호출부는 discord:false로 중복을 막는다.
    if (opts.discord === false) return;

    // 디스코드 웹훅 알림 병행 발송 (Fire-and-forget)
    sendDiscordAlert({
        title: "🚨 Cloud Functions Exception",
        description: `**Error:** ${errorMessage}\n\n**Context:**\n\`\`\`json\n${JSON.stringify(context, null, 2)}\n\`\`\``.substring(0, 3999),
        color: 16711680, // Red
    }).catch(() => {});
}

/**
 * Sentry에 경고 메시지를 전송한다.
 */
export function captureWarning(message: string, context: Record<string, unknown> = {}): void {
    const sentry = getSentry();
    if (!sentry) return;
    sentry.captureMessage(message, {
        level: "warning",
        extra: context,
    });
}

/**
 * 비동기 핸들러의 에러를 Sentry에 flush한다.
 * Cloud Functions의 짧은 수명주기에서 이벤트가 유실되지 않도록 보장.
 */
export async function flushSentry(timeoutMs = 2000): Promise<void> {
    if (!_sentry) return;
    await _sentry.flush(timeoutMs);
}
