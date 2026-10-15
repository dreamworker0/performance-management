/**
 * 공휴일 조회 — 메모리 캐시를 얹은 얇은 조립부.
 *
 * 조회 순서: 메모리 캐시 → /api/holidays(서버가 PG 에 캐시, 7일마다 공공데이터에서 새로 받음).
 * 2026-10-16 까지는 Firestore(system/holidays) → 공공데이터 원본 중계 순서였다(Firestore 종결 A3).
 */
import { getNationalHolidays, type HolidayMap } from './api/holidays';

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
        const fetched = await getNationalHolidays(year);
        cache[year] = fetched;
        return fetched;
    } catch (err) {
        console.error('공휴일 조회 실패:', err);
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
