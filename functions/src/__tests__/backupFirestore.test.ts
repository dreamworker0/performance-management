// backupFirestore — 백업 실패 시 경보 발송 및 에러 재던지기 검증
jest.mock("../discord", () => ({ sendDiscordAlert: jest.fn().mockResolvedValue(undefined) }));
jest.mock("../sentry", () => ({ captureError: jest.fn() }));

import { runFirestoreBackup, resolveBackupBucket } from "../backupFirestore";
import { sendDiscordAlert } from "../discord";
import { captureError } from "../sentry";

const fixedNow = () => new Date("2026-07-03T00:00:00.000Z");

beforeEach(() => {
    (sendDiscordAlert as jest.Mock).mockClear();
    (captureError as jest.Mock).mockClear();
});

describe("resolveBackupBucket", () => {
    it("override가 있으면 gs://·경로를 제거하고 버킷명만 반환한다", () => {
        expect(resolveBackupBucket("proj", "gs://proj.firebasestorage.app/x/y")).toBe("proj.firebasestorage.app");
        expect(resolveBackupBucket("proj", "proj.firebasestorage.app")).toBe("proj.firebasestorage.app");
    });

    it("override가 없으면 신규 기본 버킷명으로 폴백한다", () => {
        expect(resolveBackupBucket("proj")).toBe("proj.firebasestorage.app");
        expect(resolveBackupBucket("proj", "")).toBe("proj.firebasestorage.app");
    });
});

describe("runFirestoreBackup", () => {
    it("성공하면 경보를 보내지 않는다", async () => {
        const exportDocuments = jest.fn().mockResolvedValue([{ name: "op1" }]);
        const createClient = () => ({ databasePath: () => "db", exportDocuments });

        await runFirestoreBackup({ createClient, now: fixedNow });

        expect(exportDocuments).toHaveBeenCalledTimes(1);
        // 같은 날 재실행·재시도 충돌 방지를 위해 날짜 아래 시각 하위 경로가 있어야 한다.
        const arg = exportDocuments.mock.calls[0][0] as { outputUriPrefix: string };
        expect(arg.outputUriPrefix).toMatch(/\/backups\/firestore\/2026-07-03\/\d{2}-\d{2}-\d{2}$/);
        expect(sendDiscordAlert).not.toHaveBeenCalled();
        expect(captureError).not.toHaveBeenCalled();
    });

    it("실패하면 Sentry 캡처 + 전용 Discord 경보 후 에러를 재던진다", async () => {
        const boom = new Error("export permission denied");
        const createClient = () => ({
            databasePath: () => "db",
            exportDocuments: jest.fn().mockRejectedValue(boom),
        });

        await expect(runFirestoreBackup({ createClient, now: fixedNow })).rejects.toThrow(
            "export permission denied",
        );

        // Sentry: piggyback Discord는 꺼서 중복 발송 방지
        expect(captureError).toHaveBeenCalledWith(
            boom,
            expect.objectContaining({ fn: "backupFirestore" }),
            { discord: false },
        );
        // 전용 Discord 경보 1회
        expect(sendDiscordAlert).toHaveBeenCalledTimes(1);
        const alertArg = (sendDiscordAlert as jest.Mock).mock.calls[0][0];
        expect(alertArg.title).toContain("백업 실패");
        expect(alertArg.description).toContain("export permission denied");
    });
});
