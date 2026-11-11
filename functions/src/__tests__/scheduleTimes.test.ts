/**
 * 스케줄 함수의 실행 시각 — schedule 은 timeZone 기준으로 읽힌다.
 *
 * backupFirestore 와 dailyNightlyBatch 는 KST 새벽(03:00·04:30)을 뜻하고 UTC 시각
 * ("0 18 * * *"·"30 19 * * *")을 적었는데, 같은 옵션에 timeZone: "Asia/Seoul" 이 있어서
 * 실제로는 KST 18:00·19:30(퇴근 시간대)에 돌았다. timeZone 을 두는 한 schedule 은 KST 로 적는다.
 */
import type { ScheduleOptions } from "firebase-functions/v2/scheduler";

const captured: ScheduleOptions[] = [];
vi.mock("firebase-functions/v2/scheduler", () => ({
    onSchedule: (opts: ScheduleOptions, handler: unknown) => {
        captured.push(opts);
        return handler;
    },
}));
vi.mock("../discord", () => ({ sendDiscordAlert: vi.fn() }));
vi.mock("../sentry", () => ({ captureError: vi.fn() }));

async function optionsOf(load: () => Promise<unknown>): Promise<ScheduleOptions> {
    const before = captured.length;
    await load();
    return captured[before]!;
}

describe("스케줄 시각 (timeZone: Asia/Seoul 기준)", () => {
    it("backupFirestore 는 KST 03:00 에 돈다", async () => {
        const opts = await optionsOf(() => import("../backupFirestore"));
        expect(opts.timeZone).toBe("Asia/Seoul");
        expect(opts.schedule).toBe("0 3 * * *");
    });

    it("dailyNightlyBatch 는 KST 04:30 에 돈다", async () => {
        const opts = await optionsOf(() => import("../dailyNightlyBatch"));
        expect(opts.timeZone).toBe("Asia/Seoul");
        expect(opts.schedule).toBe("30 4 * * *");
    });
});
