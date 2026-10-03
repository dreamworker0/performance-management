/**
 * 공휴일 프록시 쿼리 검증 — 값이 외부 API URL에 그대로 붙으므로 숫자 형식만 받는다.
 * (검증이 없을 때는 `2026&serviceKey=...`처럼 파라미터를 끼워 넣을 수 있었다.)
 */
export function parseHolidayQuery(query: Record<string, unknown>): { solYear: string; numOfRows: string } | null {
    const { solYear, numOfRows = "50" } = query;
    if (typeof solYear !== "string" || !/^\d{4}$/.test(solYear)) return null;
    if (typeof numOfRows !== "string" || !/^\d{1,3}$/.test(numOfRows)) return null;
    const rows = Number(numOfRows);
    if (rows < 1 || rows > 100) return null;
    return { solYear, numOfRows };
}
