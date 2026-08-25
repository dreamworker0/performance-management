import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import {
    toLocalDateStr,
    toLocalMonthStr,
    monthRangeStr,
    fiscalYearRangeStr,
    dateInFiscalYear,
    isSupportedDateInput,
    DATE_INPUT_MAX,
} from '../../lib/dateUtils';

describe('dateUtils', () => {
    describe('toLocalDateStr', () => {
        it('Date 객체를 YYYY-MM-DD 형식으로 변환한다', () => {
            const date = new Date(2026, 1, 24); // 2026-02-24
            expect(toLocalDateStr(date)).toBe('2026-02-24');
        });

        it('월/일이 한 자리여도 0-패딩한다', () => {
            const date = new Date(2026, 0, 5); // 2026-01-05
            expect(toLocalDateStr(date)).toBe('2026-01-05');
        });

        it('인자 없이 호출하면 오늘 날짜를 반환한다', () => {
            const result = toLocalDateStr();
            expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        });
    });

    describe('toLocalMonthStr', () => {
        it('Date 객체를 YYYY-MM 형식으로 변환한다', () => {
            const date = new Date(2026, 11, 1); // 2026-12-01
            expect(toLocalMonthStr(date)).toBe('2026-12');
        });

        it('월이 한 자리여도 0-패딩한다', () => {
            const date = new Date(2026, 2, 15); // 2026-03-15
            expect(toLocalMonthStr(date)).toBe('2026-03');
        });
    });

    describe('isSupportedDateInput', () => {
        it('4자리 연도 날짜는 통과시킨다', () => {
            expect(isSupportedDateInput('2026-07-31')).toBe(true);
        });

        it('연도가 4자리를 넘는 값은 막는다', () => {
            // <input type="date">가 허용하는 5자리 이상 연도 — API로 나가면 500이 났던 값
            expect(isSupportedDateInput('202601-07-31')).toBe(false);
        });

        it('빈 문자열은 통과시킨다 (지우는 중)', () => {
            expect(isSupportedDateInput('')).toBe(true);
        });

        it('상한은 4자리 연도의 마지막 날이다', () => {
            expect(DATE_INPUT_MAX).toBe('9999-12-31');
            expect(isSupportedDateInput(DATE_INPUT_MAX)).toBe(true);
        });
    });

    // 이 회귀는 UTC+9에서만 재현된다 — UTC로 돌리면 버그 있는 구현도 통과하므로
    // 이 블록 안에서만 타임존을 KST로 고정한다. (운영 환경은 항상 KST)
    describe('KST 기준 날짜 밀림 (실적 입력 회귀)', () => {
        const originalTZ = process.env.TZ;

        beforeAll(() => {
            process.env.TZ = 'Asia/Seoul';
        });

        afterAll(() => {
            if (originalTZ === undefined) delete process.env.TZ;
            else process.env.TZ = originalTZ;
            vi.useRealTimers();
        });

        it('오전 9시 이전에도 오늘 날짜를 반환한다', () => {
            vi.useFakeTimers();
            vi.setSystemTime(new Date('2026-08-25T00:30:00+09:00')); // KST 8/25 00:30
            // 밀림의 기준점 — 옛 구현(toISOString)은 이 시각에 8/24를 냈다
            expect(new Date().toISOString().slice(0, 10)).toBe('2026-08-24');
            expect(toLocalDateStr()).toBe('2026-08-25');
            vi.useRealTimers();
        });

        it('monthRangeStr은 그 달의 1일과 말일을 낸다', () => {
            // 옛 구현은 8월에 '2026-07-31'~'2026-08-30'을 냈다 — 월말 실적이 빠졌다
            expect(monthRangeStr(new Date(2026, 7, 15))).toEqual({
                from: '2026-08-01',
                to: '2026-08-31',
            });
        });

        it('30일·28일로 끝나는 달의 말일도 정확히 잡는다', () => {
            expect(monthRangeStr(new Date(2026, 3, 10))).toEqual({
                from: '2026-04-01',
                to: '2026-04-30',
            });
            expect(monthRangeStr(new Date(2026, 1, 10))).toEqual({
                from: '2026-02-01',
                to: '2026-02-28',
            });
        });

        it('연말에도 연도를 넘겨 밀리지 않는다', () => {
            expect(monthRangeStr(new Date(2026, 11, 20))).toEqual({
                from: '2026-12-01',
                to: '2026-12-31',
            });
        });
    });

    describe('fiscalYearRangeStr', () => {
        const now = new Date(2026, 7, 25); // 2026-08-25

        it('활성 회계연도가 올해면 이번 달을 잡는다', () => {
            expect(fiscalYearRangeStr(2026, now)).toEqual({
                from: '2026-08-01',
                to: '2026-08-31',
            });
        });

        it('지난 회계연도면 그 연도 전체를 잡는다', () => {
            expect(fiscalYearRangeStr(2025, now)).toEqual({
                from: '2025-01-01',
                to: '2025-12-31',
            });
        });

        it('다가올 회계연도면 그 연도 전체를 잡는다', () => {
            expect(fiscalYearRangeStr(2027, now)).toEqual({
                from: '2027-01-01',
                to: '2027-12-31',
            });
        });
    });

    describe('dateInFiscalYear', () => {
        const now = new Date(2026, 7, 25); // 2026-08-25

        it('사업이 올해 회계연도면 오늘을 그대로 쓴다', () => {
            expect(dateInFiscalYear(2026, now)).toBe('2026-08-25');
        });

        it('지난 연도 사업이면 그 연도 말일로 맞춘다', () => {
            // 서버가 "사업 회계연도 ≠ 일자 연도"를 400으로 막으므로 연도를 넘기면 안 된다
            expect(dateInFiscalYear(2025, now)).toBe('2025-12-31');
        });

        it('다가올 연도 사업이면 그 연도 첫날로 맞춘다', () => {
            expect(dateInFiscalYear(2027, now)).toBe('2027-01-01');
        });
    });
});
