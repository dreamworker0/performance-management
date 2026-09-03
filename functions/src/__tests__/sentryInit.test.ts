/**
 * Cloud Functions Sentry 초기화 옵션 계약.
 *
 * 프론트·API는 release·environment·샘플링을 환경변수로 받는데 Functions만
 * 하드코딩이라 배포본을 구분할 수 없었다. 세 곳을 같은 수준으로 맞춘다.
 */
const initMock = jest.fn();

jest.mock("@sentry/node", () => ({
    init: initMock,
    captureException: jest.fn(),
    captureMessage: jest.fn(),
    flush: jest.fn().mockResolvedValue(true),
}));

jest.mock("../discord", () => ({ sendDiscordAlert: jest.fn().mockResolvedValue(undefined) }));

const ORIGINAL_ENV = process.env;

/** DSN·NODE_ENV를 모듈 최상위에서 읽으므로 매번 새로 로드한다. */
function loadSentry(env: Record<string, string | undefined>) {
    jest.resetModules();
    initMock.mockClear();
    process.env = { ...ORIGINAL_ENV, NODE_ENV: "production", SENTRY_DSN_FUNCTIONS: "https://k@o0.ingest.sentry.io/0", ...env };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require("../sentry") as typeof import("../sentry");
}

function initOptions(): Record<string, unknown> {
    expect(initMock).toHaveBeenCalledTimes(1);
    return initMock.mock.calls[0][0] as Record<string, unknown>;
}

afterEach(() => {
    process.env = ORIGINAL_ENV;
});

describe("Cloud Functions Sentry 초기화", () => {
    it("SENTRY_RELEASE를 release로 전달한다", () => {
        const { captureWarning } = loadSentry({ SENTRY_RELEASE: "bd4c5e3" });
        captureWarning("초기화 유발");

        expect(initOptions().release).toBe("bd4c5e3");
    });

    it("SENTRY_RELEASE가 없으면 release를 undefined로 남긴다", () => {
        const { captureWarning } = loadSentry({ SENTRY_RELEASE: undefined });
        captureWarning("초기화 유발");

        expect(initOptions().release).toBeUndefined();
    });

    it("environment를 환경변수로 덮어쓸 수 있고, 기본값은 cloud-functions다", () => {
        // 프론트와 같은 Sentry 프로젝트를 쓰므로 런타임 구분 태그는 유지해야 한다.
        const base = loadSentry({ SENTRY_ENVIRONMENT: undefined });
        base.captureWarning("초기화 유발");
        expect(initOptions().environment).toBe("cloud-functions");

        const staged = loadSentry({ SENTRY_ENVIRONMENT: "cloud-functions-staging" });
        staged.captureWarning("초기화 유발");
        expect(initOptions().environment).toBe("cloud-functions-staging");
    });

    it("tracesSampleRate 기본값은 0.1이고 환경변수로 조정된다", () => {
        const base = loadSentry({ SENTRY_TRACES_SAMPLE_RATE: undefined });
        base.captureWarning("초기화 유발");
        expect(initOptions().tracesSampleRate).toBe(0.1);

        const tuned = loadSentry({ SENTRY_TRACES_SAMPLE_RATE: "0" });
        tuned.captureWarning("초기화 유발");
        expect(initOptions().tracesSampleRate).toBe(0);
    });

    it("테스트 환경에서는 초기화하지 않는다", () => {
        const { captureWarning } = loadSentry({ NODE_ENV: "test" });
        captureWarning("초기화 유발");

        expect(initMock).not.toHaveBeenCalled();
    });

    it("DSN이 없으면 초기화하지 않는다", () => {
        const { captureWarning } = loadSentry({ SENTRY_DSN_FUNCTIONS: "" });
        captureWarning("초기화 유발");

        expect(initMock).not.toHaveBeenCalled();
    });
});
