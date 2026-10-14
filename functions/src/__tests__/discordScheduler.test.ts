import type { Mock } from 'vitest';
/**
 * discordScheduler.test.ts — 주간 브리핑이 **읽을 수 있는 것만 읽는지** 고정한다.
 *
 * 이 테스트가 생긴 이유: 피드백 정본이 PostgreSQL로 이관되고 Firestore `feedbacks`
 * 컬렉션이 전면 차단(2026-08-22)된 뒤에도 브리핑은 그 컬렉션을 세고 있었다.
 * Admin SDK는 rules를 우회하므로 에러가 나지 않는다 — **조용히 0이 나간다.**
 * 틀린 숫자가 매주 디스코드로 나가는 쪽이 숫자가 없는 쪽보다 나쁘다.
 *
 * Functions 런타임에서는 PG에 닿을 수 없다(Prisma 의존성이 없고, API를 부르려면
 * 슈퍼관리자 토큰이 필요하다). 그래서 지금 할 수 있는 것은 "틀린 숫자를 내보내지
 * 않는 것"까지다. 지표 자체는 브리핑이 Cloud Run으로 옮겨질 때 되살아난다
 * (docs/plans/2026-09-12-firestore-exit-plan.md 트랙 B1).
 */

// ── 외부 의존성 Mock ──
vi.mock('firebase-functions/v2/scheduler', () => ({
    onSchedule: (_opts: unknown, handler: unknown) => handler,
}));

vi.mock('../discord', () => ({
    sendDiscordAlert: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../helpers', () => ({
    recordHeartbeat: vi.fn().mockResolvedValue(undefined),
}));

/** 어느 컬렉션이 조회됐는지 기록하는 가짜 Firestore. */
const queriedCollections: string[] = [];

vi.mock('firebase-admin/firestore', () => ({
    getFirestore: () => ({
        collection: (name: string) => {
            queriedCollections.push(name);
            const chain = {
                where: () => chain,
                count: () => ({ get: async () => ({ data: () => ({ count: 3 }) }) }),
                get: async () => ({ empty: true, docs: [] }),
            };
            return chain;
        },
    }),
}));

import { sendDiscordAlert } from '../discord';
import { scheduledDiscordBriefing } from '../discordScheduler';

/** onSchedule mock 덕분에 scheduledDiscordBriefing은 핸들러 함수 그 자체다. */
function runBriefing() {
    return (scheduledDiscordBriefing as unknown as (e: unknown) => Promise<void>)({});
}

function weeklyReportPayload() {
    const mock = sendDiscordAlert as Mock;
    const call = mock.mock.calls.find((c) => String(c[0]?.title).includes('주간 리포트'));
    return call?.[0] as { fields?: { name: string; value: string }[] } | undefined;
}

describe('scheduledDiscordBriefing — 주간 리포트', () => {
    beforeEach(() => {
        queriedCollections.length = 0;
        (sendDiscordAlert as Mock).mockClear();
        // 2026-09-14(월) 00:00 UTC → KST 09:00 월요일. 주간 브리핑 분기가 켜진다.
        vi.useFakeTimers().setSystemTime(new Date('2026-09-14T00:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('월요일에는 주간 리포트를 보낸다', async () => {
        await runBriefing();
        expect(weeklyReportPayload()).toBeDefined();
    });

    it('정본이 PG로 옮겨간 feedbacks 컬렉션을 읽지 않는다', async () => {
        await runBriefing();
        expect(queriedCollections).not.toContain('feedbacks');
    });

    it('셀 수 없는 고객 의견 수를 숫자로 내보내지 않는다', async () => {
        await runBriefing();
        const names = (weeklyReportPayload()?.fields ?? []).map((f) => f.name).join(' ');
        expect(names).not.toContain('고객 의견');
    });

    it('여전히 읽을 수 있는 신규 가입 기관 수는 그대로 내보낸다', async () => {
        await runBriefing();
        const fields = weeklyReportPayload()?.fields ?? [];
        expect(fields.some((f) => f.name.includes('신규 가입 기관'))).toBe(true);
        expect(queriedCollections).toContain('organizations');
    });
});

describe('scheduledDiscordBriefing — 월요일이 아닌 날', () => {
    beforeEach(() => {
        queriedCollections.length = 0;
        (sendDiscordAlert as Mock).mockClear();
        // 2026-09-15(화) 00:00 UTC → KST 09:00 화요일.
        vi.useFakeTimers().setSystemTime(new Date('2026-09-15T00:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('주간 리포트를 보내지 않는다', async () => {
        await runBriefing();
        expect(weeklyReportPayload()).toBeUndefined();
    });
});
