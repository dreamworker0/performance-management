import type { Mock } from 'vitest';
// backupFirestore — 백업 실패 시 경보 발송 및 에러 재던지기 검증
vi.mock("../discord", () => ({ sendDiscordAlert: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../sentry", () => ({ captureError: vi.fn() }));

import { runFirestoreBackup, runBackupWithAlerting, resolveBackupBucket } from "../backupFirestore";
import { sendDiscordAlert } from "../discord";
import { captureError } from "../sentry";

const fixedNow = () => new Date("2026-07-03T00:00:00.000Z");

beforeEach(() => {
    (sendDiscordAlert as Mock).mockClear();
    (captureError as Mock).mockClear();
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
    it("성공하면 export를 호출하고 경보를 보내지 않는다", async () => {
        const exportDocuments = vi.fn().mockResolvedValue([{ name: "op1" }]);
        const createClient = () => ({ databasePath: () => "db", exportDocuments });

        await runFirestoreBackup({ createClient, now: fixedNow });

        expect(exportDocuments).toHaveBeenCalledTimes(1);
        // 같은 날 재실행·재시도 충돌 방지를 위해 날짜 아래 시각(밀리초 포함) 하위 경로가 있어야 한다.
        const arg = exportDocuments.mock.calls[0][0] as { outputUriPrefix: string };
        expect(arg.outputUriPrefix).toMatch(/\/backups\/firestore\/2026-07-03\/[\d-]+$/);
        expect(sendDiscordAlert).not.toHaveBeenCalled();
    });

    it("실패하면 예외를 던지되 경보는 보내지 않는다(경보는 오케스트레이터 담당)", async () => {
        const createClient = () => ({
            databasePath: () => "db",
            exportDocuments: vi.fn().mockRejectedValue(new Error("boom")),
        });

        await expect(runFirestoreBackup({ createClient, now: fixedNow })).rejects.toThrow("boom");
        expect(sendDiscordAlert).not.toHaveBeenCalled();
        expect(captureError).not.toHaveBeenCalled();
    });
});

describe("runBackupWithAlerting", () => {
    it("첫 시도 성공 시 재시도·경보 없음", async () => {
        const exportDocuments = vi.fn().mockResolvedValue([{ name: "op1" }]);
        const createClient = () => ({ databasePath: () => "db", exportDocuments });

        await runBackupWithAlerting({ createClient, now: fixedNow });

        expect(exportDocuments).toHaveBeenCalledTimes(1);
        expect(sendDiscordAlert).not.toHaveBeenCalled();
    });

    it("첫 시도 실패 후 재시도 성공 시 경보를 보내지 않는다", async () => {
        const exportDocuments = vi
            .fn()
            .mockRejectedValueOnce(new Error("transient"))
            .mockResolvedValueOnce([{ name: "op2" }]);
        const createClient = () => ({ databasePath: () => "db", exportDocuments });

        await runBackupWithAlerting({ createClient, now: fixedNow });

        expect(exportDocuments).toHaveBeenCalledTimes(2);
        expect(sendDiscordAlert).not.toHaveBeenCalled();
    });

    it("모든 시도 실패 시 Sentry 캡처 + Discord 경보를 '1회만' 보내고 에러를 재던진다", async () => {
        const boom = new Error("export permission denied");
        const exportDocuments = vi.fn().mockRejectedValue(boom);
        const createClient = () => ({ databasePath: () => "db", exportDocuments });

        await expect(runBackupWithAlerting({ createClient, now: fixedNow })).rejects.toThrow(
            "export permission denied",
        );

        // 2회 시도했지만 경보는 최종 1회만
        expect(exportDocuments).toHaveBeenCalledTimes(2);
        expect(captureError).toHaveBeenCalledTimes(1);
        expect(captureError).toHaveBeenCalledWith(
            boom,
            expect.objectContaining({ fn: "backupFirestore" }),
            { discord: false },
        );
        expect(sendDiscordAlert).toHaveBeenCalledTimes(1);
        const alertArg = (sendDiscordAlert as Mock).mock.calls[0][0];
        expect(alertArg.title).toContain("백업 실패");
        expect(alertArg.description).toContain("export permission denied");
    });
});
