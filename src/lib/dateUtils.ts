/**
 * dateUtils — 로컬 타임존 기준 날짜 유틸리티
 * toISOString()은 UTC 기준이라 KST(UTC+9) 환경에서 자정~오전 9시 사이에
 * 전날 날짜가 반환되는 문제를 방지하기 위해 로컬 시간 기반 함수를 제공합니다.
 */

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
 * Firestore Timestamp → 'M월 D일 (요일)' 형식
 * VehicleHistory, MyRecords 등에서 사용
 */
export function formatTimestamp(ts: TimestampLike) {
    const d = parseTimestampToDate(ts);
    if (!d) return '-';
    return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
}

/**
 * Firestore Timestamp → 'M/D(요일)' 축약 형식
 * MyRecords 등 공간이 제한된 리스트에서 사용
 */
export function formatTimestampShort(ts: TimestampLike) {
    const d = parseTimestampToDate(ts);
    if (!d) return '-';
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const weekday = d.toLocaleDateString('ko-KR', { weekday: 'short' });
    return `${m}/${day}(${weekday})`;
}

/**
 * Firestore Timestamp → 'HH:MM' 형식
 * VehicleHistory, MyRecords 등에서 사용
 */
export function formatTimestampTime(ts: TimestampLike) {
    const d = parseTimestampToDate(ts);
    if (!d) return '';
    return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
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
 * 'YYYY-MM-DD' 문자열 → 'M월 D일 (요일)' 형식
 * useSettings의 공휴일 날짜 표시에 사용
 */
export function formatDateKr(dateStr: string) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString('ko-KR', { month: 'short', day: 'numeric', weekday: 'short' });
}
