import { parseHolidayQuery } from "../holidayQuery";

// holidayProxy가 solYear·numOfRows를 검증 없이 외부 URL에 붙여, 쿼리 파라미터를 끼워 넣을 수 있었다.
describe("parseHolidayQuery", () => {
    it("정상 값은 그대로 통과한다", () => {
        expect(parseHolidayQuery({ solYear: "2026", numOfRows: "30" })).toEqual({ solYear: "2026", numOfRows: "30" });
    });

    it("numOfRows가 없으면 50을 쓴다", () => {
        expect(parseHolidayQuery({ solYear: "2026" })).toEqual({ solYear: "2026", numOfRows: "50" });
    });

    it.each([
        [{}],
        [{ solYear: "202" }],
        [{ solYear: "2026&serviceKey=evil" }],
        [{ solYear: "2026", numOfRows: "50&_type=xml" }],
        [{ solYear: "2026", numOfRows: "0" }],
        [{ solYear: "2026", numOfRows: "1000" }],
        [{ solYear: ["2026", "2027"] }],
    ])("잘못된 입력 %j 은 null", (q) => {
        expect(parseHolidayQuery(q as Record<string, unknown>)).toBeNull();
    });
});
