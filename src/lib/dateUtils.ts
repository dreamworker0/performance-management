/**
 * dateUtils — 로컬 타임존 기준 날짜 유틸리티
 * toISOString()은 UTC 기준이라 KST(UTC+9) 환경에서 자정~오전 9시 사이에
 * 전날 날짜가 반환되는 문제를 방지하기 위해 로컬 시간 기반 함수를 제공합니다.
 */
import { fiscalYearOf } from './fiscalYear';

/** Firestore Timestamp 호환 타입 */
type TimestampLike = { toDate: () => Date } | { seconds: number } | Date | string | number | null | undefined | unknown;

/**
 * 다양한 형태의 Timestamp(Firestore Timestamp, Zod 파싱 객체, Date 등)를 안전하게 Date 객체로 변환합니다.
 */
export function parseTimestampToDate(ts: TimestampLike): Date | null {
    if (!ts) return null;
    
    // 1. 이미 Date 인스턴스인 경우
    if (ts instanceof Date) {
        return ts;
    }
    
    // 2. seconds 필드를 가지고 있는 경우 (Zod를 거친 Plain Object 등 가장 흔한 케이스)
    if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: unknown }).seconds === 'number') {
        return new Date((ts as { seconds: number }).seconds * 1000);
    }

    // 3. toDate() 함수가 있는 경우 (에러 방어막과 함께 호출)
    if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: unknown }).toDate === 'function') {
        try {
            return (ts as { toDate: () => Date }).toDate();
        } catch (e) {
            // toDate 호출 시 this 바인딩 에러 등이 나면 무시하고 다음으로 패스
            console.warn('parseTimestampToDate: toDate() failed, falling back', e);
        }
    }
    
    // 4. 문자열이나 숫자인 경우
    if (typeof ts === 'string' || typeof ts === 'number') {
        const d = new Date(ts);
        return isNaN(d.getTime()) ? null : d;
    }
    
    return null;
}

/**
 * 로컬 타임존 기준 오늘 날짜를 'YYYY-MM-DD' 형식으로 반환
 * @param {Date} [date] - 기준 날짜 (기본: 현재 시각)
 * @returns {string} 'YYYY-MM-DD'
 */
export function toLocalDateStr(date?: Date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

/**
 * 로컬 타임존 기준 'YYYY-MM' 형식 반환
 * @param {Date} [date] - 기준 날짜 (기본: 현재 시각)
 * @returns {string} 'YYYY-MM'
 */
export function toLocalMonthStr(date?: Date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
}

/**
 * 로컬(KST) 기준 해당 월의 1일·말일을 'YYYY-MM-DD'로 반환
 *
 * 로컬 자정을 toISOString()으로 찍으면 UTC로 9시간 밀려 하루씩 어긋난다
 * (8월 → '2026-07-31'~'2026-08-30'). 조회 구간이 밀리면 월말 실적이
 * 기본 화면에서 빠지므로 반드시 로컬 기준으로 만든다.
 *
 * @param {Date} [date] - 기준 날짜 (기본: 현재 시각)
 * @returns {{ from: string, to: string }} 그 달 1일 ~ 말일
 */
export function monthRangeStr(date?: Date): { from: string; to: string } {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = d.getMonth();
    return {
        from: toLocalDateStr(new Date(y, m, 1)),
        to: toLocalDateStr(new Date(y, m + 1, 0)),
    };
}

/**
 * 회계연도 기준 기본 조회 구간을 'YYYY-MM-DD'로 반환
 *
 * 활성 회계연도가 올해면 이번 달, 다른 연도면 그 연도 전체를 잡는다.
 * (지난 연도 마감·다음 연도 준비 중에는 "이번 달"이 그 연도 밖이라 아무것도 안 잡힌다)
 *
 * @param {number} fiscalYear - 기준 회계연도
 * @param {Date} [now] - 현재 시각 (기본: 지금)
 */
export function fiscalYearRangeStr(fiscalYear: number, now?: Date): { from: string; to: string } {
    const today = now || new Date();
    if (fiscalYear === fiscalYearOf(today)) return monthRangeStr(today);
    return { from: `${fiscalYear}-01-01`, to: `${fiscalYear}-12-31` };
}

/**
 * 해당 회계연도 안에 들어가는 날짜를 'YYYY-MM-DD'로 반환
 *
 * 서버는 실적 일자의 연도와 사업의 회계연도가 다르면 400으로 막는다
 * (api/src/services/performanceRecordService.ts). 그래서 다른 연도 사업을
 * 고른 경우 날짜 기본값도 그 연도로 옮겨야 저장이 막히지 않는다.
 * 지난 연도는 연말, 다가올 연도는 연초로 맞춘다.
 *
 * @param {number} fiscalYear - 사업이 속한 회계연도
 * @param {Date} [now] - 현재 시각 (기본: 지금)
 */
export function dateInFiscalYear(fiscalYear: number, now?: Date): string {
    const today = now || new Date();
    const thisYear = fiscalYearOf(today);
    if (fiscalYear === thisYear) return toLocalDateStr(today);
    return fiscalYear < thisYear ? `${fiscalYear}-12-31` : `${fiscalYear}-01-01`;
}

/**
 * Firestore Timestamp 또는 Date → 'YYYY.MM.DD HH:MM' 형식
 * OrgCard, FeedbackManagement 등에서 사용
 */
export function formatTimestampFull(ts: TimestampLike) {
    const d = parseTimestampToDate(ts);
    if (!d) return null;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}.${mm}.${dd} ${hh}:${mi}`;
}

/**
 * <input type="date">에 걸어줄 연도 상한.
 * HTML 표준은 5자리 이상 연도도 유효값으로 허용해서, 연도 칸에 숫자를 하나 더 입력하면
 * value가 '202601-07-31'이 된다. API(api/src/lib/dateParam.ts)는 4자리 연도만 받으므로
 * UI도 같은 경계를 쓴다.
 */
export const DATE_INPUT_MAX = '9999-12-31';

/**
 * 날짜 입력값이 4자리 연도 형식인지 확인한다.
 * max 속성은 rangeOverflow 표시만 할 뿐 value·onChange를 막지 않으므로, API 요청으로
 * 나가는 날짜는 이 게이트로 상태 반영 자체를 걸러야 한다. 빈 문자열은 허용(지우는 중).
 */
export function isSupportedDateInput(value: string) {
    return value === '' || /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * 'YYYY-MM-DD' 문자열 → 'M월 D일 (요일)' 형식
 * useSettings의 공휴일 날짜 표시에 사용
 */
export function formatDateKr(dateStr: string) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
}
