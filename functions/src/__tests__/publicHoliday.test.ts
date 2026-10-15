/**
 * 알림톡 스케줄러의 공휴일 판단 — 2026-10-16 Firestore system/holidays 대신 공공데이터에 직접 묻는다.
 */
import { findPublicHolidayName } from "../publicHoliday";

function respond(body: unknown, ok = true, status = 200) {
    return vi.fn().mockResolvedValue({ ok, status, json: async () => body });
}
function body(items: unknown, resultCode = "00") {
    return { response: { header: { resultCode }, body: { items } } };
}

describe("findPublicHolidayName", () => {
    it("그날이 공휴일이면 이름을 준다 — 그 달만 묻는다", async () => {
        const fetchImpl = respond(body({ item: [
            { isHoliday: "Y", locdate: 20261003, dateName: "개천절" },
            { isHoliday: "Y", locdate: 20261009, dateName: "한글날" },
        ] }));

        await expect(findPublicHolidayName("2026-10-09", "k", fetchImpl)).resolves.toBe("한글날");
        const url = String(fetchImpl.mock.calls[0][0]);
        expect(url).toContain("solYear=2026");
        expect(url).toContain("solMonth=10");
    });

    it("공휴일이 아니면 null — 하나면 객체로 와도 된다", async () => {
        await expect(findPublicHolidayName("2026-10-08", "k", respond(body({ item: { isHoliday: "Y", locdate: "20261009", dateName: "한글날" } }))))
            .resolves.toBeNull();
    });

    it("그 달에 공휴일이 없으면(items 가 빈 문자열) null", async () => {
        await expect(findPublicHolidayName("2026-11-10", "k", respond(body("")))).resolves.toBeNull();
    });

    it("isHoliday 가 N 이면 공휴일이 아니다", async () => {
        await expect(findPublicHolidayName("2026-10-05", "k", respond(body({ item: { isHoliday: "N", locdate: 20261005, dateName: "평일" } }))))
            .resolves.toBeNull();
    });

    it("HTTP 오류·결과 코드 비정상은 던진다 — 정책은 호출부가 정한다", async () => {
        await expect(findPublicHolidayName("2026-10-09", "k", respond({}, false, 500))).rejects.toThrow();
        await expect(findPublicHolidayName("2026-10-09", "k", respond(body("", "30")))).rejects.toThrow();
    });
});
