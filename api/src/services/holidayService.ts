/**
 * 공휴일 — 전국 공휴일(전역 캐시)과 기관 휴일.
 *
 * 2026-10-16 Firestore 에서 옮겼다(Firestore 종결 A3 — docs/plans/2026-09-12-firestore-exit-plan.md §2-3).
 *   · 전국 공휴일: system/holidays 대신 PG holidays. 예전에는 Functions syncHolidaysScheduled 가
 *     매월 1일 채웠다. 이제 스케줄러 없이 요청 때 연도별 신선도(holiday_years.fetchedAt)를 보고
 *     오래됐으면 공공데이터에서 다시 받는다(lazy 캐시). 임시공휴일도 최대 FRESH_MS 안에 반영된다.
 *   · 기관 휴일: organizations/{id}/customHolidays 대신 PG custom_holidays.
 */
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';

/** 연도 캐시를 믿는 기간 — 이 안이면 외부 API 를 부르지 않는다 */
export const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** 공휴일이 0건인 연도(아직 발표 전인 내년 등)는 더 자주 다시 본다 */
export const EMPTY_FRESH_MS = 24 * 60 * 60 * 1000;
/**
 * 공공데이터 요청을 끊는 시간. 2026-10-16 운영에서 Cloud Run 이 apis.data.go.kr 에 연결하지 못해
 * 매번 기본 연결 대기(10초)를 다 쓰고 실패했다 — 캐시가 오래되면 공휴일 요청마다 10초가 걸린다.
 */
export const FETCH_TIMEOUT_MS = 3_000;
/** 받기에 실패한 연도는 이 시간 동안 다시 묻지 않는다(인스턴스별 메모리) */
export const RETRY_AFTER_MS = 60 * 60 * 1000;
/** 기관 휴일 목록 상한 */
const CUSTOM_LIST_LIMIT = 1000;

export type HolidayMap = Record<string, string>;

function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

interface PublicHolidayItem {
  isHoliday?: string;
  locdate?: number | string;
  dateName?: string;
}

/** 공공데이터 응답 본문 → { 'YYYY-MM-DD': 이름 }. 결과 코드가 정상이 아니면 던진다(빈 값을 캐시하지 않게). */
export function parsePublicHolidayResponse(data: unknown): HolidayMap {
  const res = (data as { response?: { header?: { resultCode?: string }; body?: { items?: unknown } } })?.response;
  if (!res || res.header?.resultCode !== '00') {
    throw new Error(`공공데이터 결과 코드 비정상: ${res?.header?.resultCode ?? '(없음)'}`);
  }
  // 결과가 없으면 items 가 빈 문자열로 온다. 하나면 배열이 아니라 객체로 온다.
  const raw = (res.body?.items as { item?: PublicHolidayItem | PublicHolidayItem[] } | '' | undefined) || undefined;
  const item = raw?.item;
  const list = item ? (Array.isArray(item) ? item : [item]) : [];
  const map: HolidayMap = {};
  for (const it of list) {
    if (it?.isHoliday !== 'Y' || !it.locdate || !it.dateName) continue;
    const s = String(it.locdate);
    map[`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`] = String(it.dateName).slice(0, 50);
  }
  return map;
}

/** 공공데이터 포털에서 한 해 공휴일을 받는다. 실패하면 던진다. */
export async function fetchPublicHolidays(year: number): Promise<HolidayMap> {
  const apiKey = process.env.HOLIDAY_API_KEY;
  if (!apiKey) throw httpError(503, '공휴일 조회 서비스가 설정되지 않았습니다.');
  // serviceKey 는 이미 인코딩된 값이라 URL 을 직접 이어 붙인다(이중 인코딩 방지 — 기존 /api/holiday 와 같다).
  const url = `https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?serviceKey=${apiKey}&solYear=${year}&numOfRows=100&_type=json`;
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`공공데이터 HTTP ${response.status}`);
  return parsePublicHolidayResponse(await response.json());
}

/** 연도별 마지막 실패 시각 — 인스턴스 메모리. 재시작하면 한 번 더 시도할 뿐이다 */
const lastFailureAt = new Map<number, number>();

/** 테스트용 — 실패 기록을 비운다 */
export function resetHolidayFetchBackoff(): void {
  lastFailureAt.clear();
}

function toMap(rows: Array<{ date: string; name: string }>): HolidayMap {
  return Object.fromEntries(rows.map((r) => [r.date, r.name]));
}

async function saveYear(year: number, map: HolidayMap, now: Date): Promise<void> {
  const data = Object.entries(map).map(([date, name]) => ({ date, name, year }));
  await prisma.$transaction([
    prisma.holiday.deleteMany({ where: { year } }),
    prisma.holiday.createMany({ data, skipDuplicates: true }),
    prisma.holidayYear.upsert({ where: { year }, create: { year, fetchedAt: now }, update: { fetchedAt: now } }),
  ]);
}

/**
 * 한 해의 전국 공휴일. 캐시가 신선하면 PG 에서, 아니면 공공데이터에서 받아 PG 를 갱신한다.
 * 공공데이터가 실패하면 PG 에 있는 값(오래됐어도)을 준다. 아무것도 없을 때만 502.
 * 실패한 연도는 RETRY_AFTER_MS 동안 외부 API 를 다시 부르지 않는다 — 장애 중에 요청마다 기다리지 않게.
 */
export async function getNationalHolidays(
  year: number,
  deps: { fetchYear?: (y: number) => Promise<HolidayMap>; now?: () => Date } = {},
): Promise<HolidayMap> {
  const fetchYear = deps.fetchYear ?? fetchPublicHolidays;
  const now = (deps.now ?? (() => new Date()))();

  const [meta, rows] = await Promise.all([
    prisma.holidayYear.findUnique({ where: { year } }),
    prisma.holiday.findMany({ where: { year }, orderBy: { date: 'asc' }, select: { date: true, name: true } }),
  ]);
  const ttl = rows.length > 0 ? FRESH_MS : EMPTY_FRESH_MS;
  if (meta && now.getTime() - meta.fetchedAt.getTime() < ttl) return toMap(rows);

  const failedAt = lastFailureAt.get(year);
  if (failedAt !== undefined && now.getTime() - failedAt < RETRY_AFTER_MS) {
    if (rows.length > 0) return toMap(rows);
    throw httpError(502, '공휴일 정보를 가져오지 못했습니다.');
  }

  try {
    const fresh = await fetchYear(year);
    await saveYear(year, fresh, now);
    lastFailureAt.delete(year);
    return fresh;
  } catch (err) {
    // 키 미설정(503) 같은 설정 오류는 기다려도 낫지 않으니 쉬는 기간을 두지 않고 그대로 알린다
    if (!(err as { status?: number })?.status) {
      lastFailureAt.set(year, now.getTime());
      logger.warn({ year, err: (err as Error)?.message, stale: rows.length > 0 }, '공공데이터 공휴일 받기 실패');
    }
    if (rows.length > 0) return toMap(rows);
    if ((err as { status?: number })?.status) throw err;
    throw httpError(502, '공휴일 정보를 가져오지 못했습니다.');
  }
}

// ── 기관 휴일 ─────────────────────────────────────────────────────────

const CUSTOM_SELECT = { id: true, date: true, name: true, createdAt: true } as const;

export async function listCustomHolidays(organizationId: string) {
  return prisma.customHoliday.findMany({
    where: { organizationId },
    select: CUSTOM_SELECT,
    orderBy: { date: 'asc' },
    take: CUSTOM_LIST_LIMIT,
  });
}

export async function createCustomHoliday(organizationId: string, input: { date: string; name: string }) {
  try {
    return await prisma.customHoliday.create({
      data: { organizationId, date: input.date, name: input.name.trim() },
      select: CUSTOM_SELECT,
    });
  } catch (err) {
    if ((err as { code?: string })?.code === 'P2002') throw httpError(409, '같은 날짜에 이미 등록된 휴일이 있습니다.');
    throw err;
  }
}

export async function deleteCustomHoliday(organizationId: string, id: string) {
  const { count } = await prisma.customHoliday.deleteMany({ where: { id, organizationId } });
  if (count === 0) throw httpError(404, '휴일을 찾을 수 없습니다.');
}
