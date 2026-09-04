/**
 * 공공데이터 포털 — 한국천문연구원 특일 정보 API 호출.
 * https://www.data.go.kr/data/15012690/openapi.do
 *
 * apiFetch를 쓰지 않는 이유
 *   apiFetch는 Cloud Run API(`VITE_API_URL ?? '/api'`)를 향한다. 공휴일은 그쪽이 아니라
 *   Cloud Functions의 holidayProxy(운영)와 Vite 프록시(개발)로 나가고, 응답도 공공데이터
 *   포털 원형이라 우리 API 규약과 다르다. 그래서 이 모듈이 fetch를 직접 부른다 —
 *   대신 lib/api/ 안에 둬서 컴포넌트가 fetch를 만지지 않게 한다(CLAUDE.md 절대 규칙 6).
 */
import { auth } from '../firebase';

const API_KEY = import.meta.env.VITE_HOLIDAY_API_KEY;

/** 공휴일 맵 — { 'YYYY-MM-DD': '공휴일명' } */
export type HolidayMap = Record<string, string>;

interface HolidayItem {
    isHoliday: string;
    locdate: number | string;
    dateName: string;
}

/**
 * 운영의 holidayProxy(Cloud Functions)는 Firebase Auth 토큰을 요구한다.
 * 로그인 상태가 아니거나 토큰 발급에 실패하면 빈 헤더 — 프록시가 401로 답하고
 * 호출부는 빈 맵을 받는다(공휴일 때문에 화면이 죽지는 않는다).
 */
async function authHeaders(): Promise<Record<string, string>> {
    try {
        const token = await auth.currentUser?.getIdToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
        return {};
    }
}

/** locdate(20260301 또는 '20260301') → '2026-03-01' */
function toDateString(locdate: number | string): string {
    const s = String(locdate);
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

/** 공공데이터 응답 본문에서 공휴일만 추려 맵으로 만든다. */
export function parseHolidayResponse(data: unknown): HolidayMap {
    const items = (data as { response?: { body?: { items?: { item?: HolidayItem | HolidayItem[] } } } })
        ?.response?.body?.items?.item;
    if (!items) return {};

    // item은 결과가 하나면 배열이 아니라 객체로 온다.
    const list = Array.isArray(items) ? items : [items];

    const map: HolidayMap = {};
    for (const item of list) {
        if (item?.isHoliday === 'Y') map[toDateString(item.locdate)] = item.dateName;
    }
    return map;
}

/**
 * 해당 연도의 공휴일을 공공데이터 포털에서 받아 온다.
 * 응답이 정상이 아니면 빈 맵 — 던지지 않는다.
 */
export async function fetchHolidaysFromPublicApi(year: number): Promise<HolidayMap> {
    // 개발은 Vite 프록시가 data.go.kr로 직접 보낸다(서비스 키를 쿼리에 싣는다).
    // 운영은 Cloud Functions holidayProxy가 키를 들고 대신 호출한다.
    const url = import.meta.env.DEV
        ? `/api/holiday/getRestDeInfo?serviceKey=${API_KEY}&solYear=${year}&numOfRows=50&_type=json`
        : `/api/holiday?solYear=${year}&numOfRows=50`;

    const res = await fetch(url, {
        headers: import.meta.env.PROD ? await authHeaders() : {},
    });

    if (!res.ok) {
        console.error('공휴일 API 응답 오류:', res.status);
        return {};
    }

    return parseHolidayResponse(await res.json());
}
