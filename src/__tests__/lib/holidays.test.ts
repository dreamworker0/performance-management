/**
 * 공휴일 조회 — 저장소·페칭 분리 후 동작 계약.
 *
 * holidayApi.ts는 fetch를 직접 부르고(규칙 6 위반) Firestore도 직접 읽었다(규칙 7 위반).
 * 그 둘을 각각 lib/api/holidays.ts·lib/firestore/holidays.ts로 옮기면서, 조회 순서와
 * 폴백 동작이 그대로인지 이 테스트가 지킨다. 순서가 뒤집히면 공휴일 하나 때문에
 * 매 렌더마다 외부 API를 때리게 된다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const getSystemHolidays = vi.fn();
const fetchHolidaysFromPublicApi = vi.fn();

vi.mock('../../lib/firestore/holidays', () => ({
    getSystemHolidays: (...args: unknown[]) => getSystemHolidays(...args),
}));
vi.mock('../../lib/api/holidays', () => ({
    fetchHolidaysFromPublicApi: (...args: unknown[]) => fetchHolidaysFromPublicApi(...args),
}));

// 모듈 수준 캐시가 테스트 사이에 새는 것을 막으려면 매번 새로 import해야 한다.
async function freshModule() {
    vi.resetModules();
    return import('../../lib/holidayApi');
}

beforeEach(() => {
    getSystemHolidays.mockReset();
    fetchHolidaysFromPublicApi.mockReset();
});

describe('fetchPublicHolidays', () => {
    it('Firestore에 있으면 외부 API를 부르지 않는다', async () => {
        getSystemHolidays.mockResolvedValue({ '2026-01-01': '신정' });
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({ '2026-01-01': '신정' });
        expect(fetchHolidaysFromPublicApi).not.toHaveBeenCalled();
    });

    it('Firestore에 없으면 외부 API로 폴백한다', async () => {
        getSystemHolidays.mockResolvedValue(null);
        fetchHolidaysFromPublicApi.mockResolvedValue({ '2026-03-01': '삼일절' });
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({ '2026-03-01': '삼일절' });
        expect(fetchHolidaysFromPublicApi).toHaveBeenCalledWith(2026);
    });

    it('Firestore가 실패해도 외부 API로 폴백한다', async () => {
        // 공휴일을 못 읽는다고 화면이 죽으면 안 된다 — 조용히 폴백한다.
        getSystemHolidays.mockRejectedValue(new Error('permission-denied'));
        fetchHolidaysFromPublicApi.mockResolvedValue({ '2026-05-05': '어린이날' });
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({ '2026-05-05': '어린이날' });
    });

    it('둘 다 실패하면 빈 객체를 준다 — 던지지 않는다', async () => {
        getSystemHolidays.mockRejectedValue(new Error('down'));
        fetchHolidaysFromPublicApi.mockRejectedValue(new Error('down'));
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({});
    });

    it('같은 연도를 두 번 물으면 두 번째는 캐시로 답한다', async () => {
        getSystemHolidays.mockResolvedValue({ '2026-01-01': '신정' });
        const { fetchPublicHolidays } = await freshModule();

        await fetchPublicHolidays(2026);
        await fetchPublicHolidays(2026);
        expect(getSystemHolidays).toHaveBeenCalledTimes(1);
    });

    it('연도가 다르면 각각 조회한다', async () => {
        getSystemHolidays.mockResolvedValue({ '2026-01-01': '신정' });
        const { fetchPublicHolidays } = await freshModule();

        await fetchPublicHolidays(2026);
        await fetchPublicHolidays(2027);
        expect(getSystemHolidays).toHaveBeenCalledTimes(2);
    });

    it('실패한 조회는 캐시하지 않는다 — 다음 호출에서 다시 시도한다', async () => {
        // 일시적 장애를 캐시해 버리면 그 세션 내내 공휴일이 사라진다.
        // (성공한 빈 응답은 지금도 캐시한다 — 이번 이관에서 바꾸지 않는다.)
        getSystemHolidays.mockResolvedValue(null);
        fetchHolidaysFromPublicApi.mockRejectedValueOnce(new Error('일시 장애'));
        const { fetchPublicHolidays } = await freshModule();

        await expect(fetchPublicHolidays(2026)).resolves.toEqual({});

        fetchHolidaysFromPublicApi.mockResolvedValueOnce({ '2026-01-01': '신정' });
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
