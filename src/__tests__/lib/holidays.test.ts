/**
 * 공휴일 조회 — 메모리 캐시 + /api/holidays 동작 계약.
 *
 * 2026-10-16 Firestore system/holidays 를 걷어내고(Firestore 종결 A3) 서버의 PG 캐시 한 곳에서
 * 받도록 바꿨다. 예전 "Firestore 먼저, 없거나 실패하면 공공데이터" 두 갈래 검증은 그 경로가
 * 없어져 하나로 줄었다. 캐시·실패 처리 계약은 그대로다 — 공휴일 하나 때문에 매 렌더마다
 * 서버를 때리거나, 일시 장애로 세션 내내 공휴일이 사라지면 안 된다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getNationalHolidays = vi.fn();

vi.mock('../../lib/api/holidays', () => ({
    getNationalHolidays: (...args: unknown[]) => getNationalHolidays(...args),
}));

// 모듈 수준 캐시가 테스트 사이에 새는 것을 막으려면 매번 새로 import해야 한다.
async function freshModule() {
    vi.resetModules();
    return import('../../lib/holidayApi');
}

beforeEach(() => {
    getNationalHolidays.mockReset();
});

describe('fetchPublicHolidays', () => {
    it('서버에서 그 연도 공휴일을 받는다', async () => {
        getNationalHolidays.mockResolvedValue({ '2026-03-01': '삼일절' });
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({ '2026-03-01': '삼일절' });
        expect(getNationalHolidays).toHaveBeenCalledWith(2026);
    });

    it('실패하면 빈 객체를 준다 — 던지지 않는다', async () => {
        // 공휴일을 못 읽는다고 화면이 죽으면 안 된다.
        getNationalHolidays.mockRejectedValue(new Error('down'));
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({});
    });

    it('같은 연도를 두 번 물으면 두 번째는 캐시로 답한다', async () => {
        getNationalHolidays.mockResolvedValue({ '2026-01-01': '신정' });
        const { fetchPublicHolidays } = await freshModule();

        await fetchPublicHolidays(2026);
        await fetchPublicHolidays(2026);
        expect(getNationalHolidays).toHaveBeenCalledTimes(1);
    });

    it('연도가 다르면 각각 조회한다', async () => {
        getNationalHolidays.mockResolvedValue({ '2026-01-01': '신정' });
        const { fetchPublicHolidays } = await freshModule();

        await fetchPublicHolidays(2026);
        await fetchPublicHolidays(2027);
        expect(getNationalHolidays).toHaveBeenCalledTimes(2);
    });

    it('실패한 조회는 캐시하지 않는다 — 다음 호출에서 다시 시도한다', async () => {
        // 일시적 장애를 캐시해 버리면 그 세션 내내 공휴일이 사라진다.
        getNationalHolidays.mockRejectedValueOnce(new Error('일시 장애'));
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({});

        getNationalHolidays.mockResolvedValueOnce({ '2026-01-01': '신정' });
        await expect(fetchPublicHolidays(2026)).resolves.toEqual({ '2026-01-01': '신정' });
    });
});

describe('groupHolidaysByMonth', () => {
    it('월별로 묶고 날짜순으로 정렬한다', async () => {
        const { groupHolidaysByMonth } = await freshModule();
        expect(
            groupHolidaysByMonth({
                '2026-03-01': '삼일절',
                '2026-01-01': '신정',
                '2026-03-15': '가짜휴일',
            }),
        ).toEqual({
            1: [{ date: '2026-01-01', name: '신정' }],
            3: [
                { date: '2026-03-01', name: '삼일절' },
                { date: '2026-03-15', name: '가짜휴일' },
            ],
        });
    });

    it('빈 입력은 빈 객체다', async () => {
        const { groupHolidaysByMonth } = await freshModule();
        expect(groupHolidaysByMonth({})).toEqual({});
    });
});
