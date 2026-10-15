/**
 * publicHoliday — 특정 날짜가 공휴일인지 공공데이터 포털(한국천문연구원 특일 정보)에 직접 묻는다.
 *
 * 2026-10-16 Firestore system/holidays 를 걷어내며(Firestore 종결 A3) 만들었다. 예전에는
 * syncHolidaysScheduled 가 매월 채운 그 문서를 알림톡 스케줄러가 읽었다. 이제 스케줄러를 없앴고
 * 전국 공휴일 캐시는 Cloud Run(/api/holidays, PG)에 있다. Functions 가 Cloud Run 을 부르려면
 * 서비스 간 인증을 새로 만들어야 해서, 이미 가진 HOLIDAY_API_KEY 로 그 달만 직접 묻는다.
 */

interface HolidayItem {
    isHoliday?: string;
    locdate?: number | string;
    dateName?: string;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/**
 * dateStr('YYYY-MM-DD')이 공휴일이면 이름을, 아니면 null 을 돌려준다.
 * 응답이 비정상(HTTP 오류·결과 코드 ≠ 00·파싱 실패)이면 던진다 — 호출부가 정책을 정한다.
 */
export async function findPublicHolidayName(
    dateStr: string,
    apiKey: string,
    fetchImpl: FetchLike = fetch as unknown as FetchLike,
): Promise<string | null> {
    const [y, m] = dateStr.split("-");
    // serviceKey 는 이미 인코딩된 값이라 URL 을 직접 이어 붙인다(이중 인코딩 방지).
    const url =
        "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo" +
        `?serviceKey=${apiKey}&solYear=${y}&solMonth=${m}&numOfRows=50&_type=json`;

    const response = await fetchImpl(url);
    if (!response.ok) throw new Error(`공공데이터 HTTP ${response.status}`);

    const res = (await response.json() as {
        response?: { header?: { resultCode?: string }; body?: { items?: { item?: HolidayItem | HolidayItem[] } | "" } };
    })?.response;
    if (!res || res.header?.resultCode !== "00") {
        throw new Error(`공공데이터 결과 코드 비정상: ${res?.header?.resultCode ?? "(없음)"}`);
    }

    const raw = res.body?.items || undefined;
    const item = raw?.item;
    const list = item ? (Array.isArray(item) ? item : [item]) : [];
    const compact = dateStr.replace(/-/g, "");
    const hit = list.find((it) => it?.isHoliday === "Y" && String(it.locdate) === compact);
    return hit?.dateName ?? null;
}
