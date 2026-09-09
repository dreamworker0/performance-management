// 연령대 구간 — 프론트엔드·백엔드 공용 정본(shared).
//
// 이용자 목록의 연령대 필터가 쓴다. 화면은 라벨을 그리고 서버는 생년월일 범위를
// 만드는데, 두 정의가 갈라지면 "40대로 걸렀는데 39세가 나온다"가 된다.
// 그래서 구간도 나이 계산도 여기 하나에 둔다.
//
// ── 나이 기준 ────────────────────────────────────────────────────
// 만 나이다(2023년 법적 통일). src/types/client.ts 의 computeAge, 그리고 통계의
// ageBandLabel 과 같은 계산이다 — 생일이 지났는지를 월·일로 따진다.
//
// 시각 기준은 **KST 달력 날짜**다. birthDate 는 Prisma `@db.Date` 라 UTC 자정으로
// 저장되고, 서버(Cloud Run)는 UTC, 브라우저는 로컬로 돈다. 기준일을 그대로 쓰면
// 한국 시간 자정~오전 9시 사이에 하루가 어긋나 생일 당일 사람이 한 살 적게 걸린다.
// shared/fiscalYear.ts 가 같은 이유로 +9h 보정을 쓴다.
//
// ── 구간이 70대이상에서 멈추는 이유 ──────────────────────────────
// 현장 요청이 그렇다(0~9세 / 10대 … / 70대이상). 통계 화면(AGE_BAND_ORDER)은
// 80대·90대 이상까지 따로 세므로 **두 화면의 칸이 다르다** — 목록 필터의 "70대이상"은
// 통계의 70대+80대+90대 이상을 합친 것이다. 맞춰 쓸 때 주의.

const KST_OFFSET_MS = 9 * 60 * 60 * 1000; // UTC+9, DST 없음

/** 화면·API가 함께 쓰는 구간 식별자. URL 쿼리에 그대로 실린다. */
export type AgeBand = '0-9' | '10-19' | '20-29' | '30-39' | '40-49' | '50-59' | '60-69' | '70+';

export interface AgeBandDef {
  value: AgeBand;
  label: string;
  /** 포함하는 최소 만 나이 */
  min: number;
  /** 포함하는 최대 만 나이. 상한이 없으면 null('70+'). */
  max: number | null;
}

export const AGE_BANDS: readonly AgeBandDef[] = [
    { value: '0-9', label: '0~9세', min: 0, max: 9 },
    { value: '10-19', label: '10대', min: 10, max: 19 },
    { value: '20-29', label: '20대', min: 20, max: 29 },
    { value: '30-39', label: '30대', min: 30, max: 39 },
    { value: '40-49', label: '40대', min: 40, max: 49 },
    { value: '50-59', label: '50대', min: 50, max: 59 },
    { value: '60-69', label: '60대', min: 60, max: 69 },
    { value: '70+', label: '70대 이상', min: 70, max: null },
] as const;

export const AGE_BAND_VALUES = AGE_BANDS.map((b) => b.value);

export function isAgeBand(v: unknown): v is AgeBand {
    return typeof v === 'string' && AGE_BAND_VALUES.includes(v as AgeBand);
}

// ── "생년월일 없음" ─────────────────────────────────────────────
// 이용자 목록의 나이 칸은 연령대와 "생년월일 없음"을 함께 다룬다. 칸이 하나인 이유는
// 두 값이 동시에 성립하지 않기 때문이다 — "40대"이면서 "생년월일 없음"일 수는 없다.
//
// 왜 필요했나: 연령대 필터는 생년월일 **범위** 조건이라 값이 없는 이용자는 구조적으로
// 빠진다. 생년월일이 빈 이용자를 찾을 방법이 아예 없었다(2026-09-09, 달력에 없는
// 생년월일이 500을 만들던 동안 중복 확인이 조용히 실패하며 그런 이용자가 남았다).
export const AGE_FILTER_NONE = 'none';

/** 나이 칸이 받는 값 — 연령대이거나 "생년월일 없음"이다. */
export type ClientAgeFilter = AgeBand | typeof AGE_FILTER_NONE;

export function isClientAgeFilter(v: unknown): v is ClientAgeFilter {
    return v === AGE_FILTER_NONE || isAgeBand(v);
}

export function ageBandLabelOf(band: AgeBand): string {
    return AGE_BANDS.find((b) => b.value === band)?.label ?? band;
}

/** 기준 시각의 KST 달력 날짜를 UTC 자정 Date 로 돌려준다(birthDate 저장 형태와 맞춘다). */
function kstToday(now: Date): Date {
    const kst = new Date(now.getTime() + KST_OFFSET_MS);
    return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()));
}

/**
 * 기준일에서 years 년을 뺀 날짜.
 *
 * 2월 29일생을 평년으로 옮기면 3월 1일로 넘어가 하루가 밀린다. 그러면 2/29 생일자가
 * 평년 2월 28일에 한 살 더 먹은 것으로 계산된다 — 만 나이 관행(2월 28일에 나이를 먹는다)과
 * 어긋나지 않도록 그 달의 마지막 날로 당긴다.
 */
function minusYears(date: Date, years: number): Date {
    const y = date.getUTCFullYear() - years;
    const m = date.getUTCMonth();
    const d = date.getUTCDate();
    const lastDayOfMonth = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(d, lastDayOfMonth)));
}

export interface BirthDateRange {
    /** 이 날짜 **이하**로 태어났어야 한다(= 나이가 min 이상). */
    lte: Date;
    /** 이 날짜 **초과**로 태어났어야 한다(= 나이가 max 이하). 상한이 없으면 없다. */
    gt?: Date;
}

/**
 * 연령대 → 생년월일 범위.
 *
 * 나이를 SQL 에서 계산하지 않고 범위로 바꾸는 이유: 생년월일 컬럼의 인덱스를 쓸 수 있고,
 * 무엇보다 **페이지네이션이 맞는다**. 메모리에서 거르면 total 과 페이지 수가 틀어진다.
 *
 * 만 나이 n 이상 ⟺ 생년월일 ≤ (기준일 − n년)
 * 만 나이 n 이하 ⟺ 생년월일 > (기준일 − (n+1)년)
 */
export function ageBandToBirthDateRange(band: AgeBand, now: Date = new Date()): BirthDateRange {
    const def = AGE_BANDS.find((b) => b.value === band);
    if (!def) throw new Error(`알 수 없는 연령대: ${band}`);

    const today = kstToday(now);
    const range: BirthDateRange = { lte: minusYears(today, def.min) };
    if (def.max !== null) range.gt = minusYears(today, def.max + 1);
    return range;
}
