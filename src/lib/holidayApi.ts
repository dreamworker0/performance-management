/**
 * 공휴일 조회 — 저장소·페칭을 고르는 얇은 조립부.
 *
 * 조회 순서: 메모리 캐시 → Firestore(system/holidays) → 공공데이터 포털 API.
 * Functions의 syncHolidaysScheduled가 Firestore를 채워 두므로 평소엔 두 번째에서 끝난다.
 * 외부 API는 그게 비었을 때만 쓰는 폴백이다.
 *
 * 실제 입출력은 각각 규칙에 맞는 자리에 있다(CLAUDE.md 절대 규칙 6·7):
 *   · HTTP  → lib/api/holidays.ts
 *   · Firestore → lib/firestore/holidays.ts
 * 예전에는 이 파일이 fetch와 getDoc을 직접 불렀다.
 */
import { fetchHolidaysFromPublicApi, type HolidayMap } from './api/holidays';
import { getSystemHolidays } from './firestore/holidays';

// 연도별 메모리 캐시. 실패한 조회는 담지 않는다 — 일시적 장애를 캐시하면
// 그 세션 내내 공휴일이 사라진다.
const cache: Record<number, HolidayMap> = {};

/**
 * 특정 연도의 공휴일 목록.
 * @returns { 'YYYY-MM-DD': '공휴일명' } — 어느 경로도 못 쓰면 빈 객체(던지지 않는다).
 */
export const fetchPublicHolidays = async (year: number): Promise<HolidayMap> => {
    if (cache[year]) return cache[year];

    try {
        const stored = await getSystemHolidays(year);
        if (stored) {
            cache[year] = stored;
            return stored;
        }
    } catch (dbError) {
        console.warn('Firestore에서 휴일 정보를 가져오지 못했습니다. API 폴백을 시도합니다.', dbError);
    }

    try {
        const fetched = await fetchHolidaysFromPublicApi(year);
        cache[year] = fetched;
        return fetched;
    } catch (err) {
        console.error('공휴일 API 호출 실패:', err);
        return {};
    }
};

/**
 * 공휴일 데이터를 월별로 그룹핑한다.
 * @returns { month: [{ date, name }] } — 각 월 안에서는 날짜 오름차순.
 */
export const groupHolidaysByMonth = (holidayMap: HolidayMap) => {
    const grouped: Record<number, { date: string; name: string }[]> = {};
    Object.entries(holidayMap)
        .sort(([a], [b]) => a.localeCompare(b))
        .forEach(([date, name]) => {
            const month = parseInt(date.slice(5, 7));
            if (!grouped[month]) grouped[month] = [];
            grouped[month].push({ date, name });
        });
    return grouped;
};
