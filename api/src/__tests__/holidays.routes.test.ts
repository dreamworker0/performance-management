import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// 공휴일 — 2026-10-16 Firestore 에서 PG 로 옮겼다(Firestore 종결 A3).
// 전국 공휴일은 스케줄러 없이 요청 때 신선도를 보고 공공데이터에서 다시 받는 lazy 캐시다.

vi.mock('../lib/prisma.js', () => {
  const prisma: Record<string, unknown> = {
    holiday: { findMany: vi.fn(), deleteMany: vi.fn(), createMany: vi.fn() },
    holidayYear: { findUnique: vi.fn(), upsert: vi.fn() },
    customHoliday: { findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  };
  prisma.$transaction = vi.fn(async (ops: unknown[]) => Promise.all(ops));
  return { prisma };
});
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => { throw new Error('공휴일이 Firestore 를 건드렸다'); },
}));

import router from '../routes/holidays.js';
import {
  getNationalHolidays, parsePublicHolidayResponse, fetchPublicHolidays, resetHolidayFetchBackoff,
  FRESH_MS, EMPTY_FRESH_MS, FETCH_TIMEOUT_MS, RETRY_AFTER_MS,
} from '../services/holidayService.js';
import { prisma } from '../lib/prisma.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(role: Role = 'employee', organizationId: string | null = 'org1') {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => { Object.assign(req, { role, uid: 'u1', organizationId }); next(); });
  app.use('/api/holidays', router);
  app.use(errorHandler);
  return app;
}

const NOW = new Date('2026-10-16T00:00:00Z');
const ROWS = [{ date: '2026-10-03', name: '개천절' }, { date: '2026-10-09', name: '한글날' }];
const fetchYear = vi.fn();

function publicBody(items: unknown, resultCode = '00') {
  return { response: { header: { resultCode }, body: { items } } };
}

beforeEach(() => {
  for (const fn of [
    prisma.holiday.findMany, prisma.holiday.deleteMany, prisma.holiday.createMany,
    prisma.holidayYear.findUnique, prisma.holidayYear.upsert,
    prisma.customHoliday.findMany, prisma.customHoliday.create, prisma.customHoliday.deleteMany,
  ]) vi.mocked(fn).mockReset();
  fetchYear.mockReset();
  resetHolidayFetchBackoff();
});

describe('getNationalHolidays — lazy 캐시', () => {
  it('신선한 캐시면 외부 API 를 부르지 않는다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(NOW.getTime() - FRESH_MS + 60_000) } as never);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never);

    const map = await getNationalHolidays(2026, { fetchYear, now: () => NOW });

    expect(map).toEqual({ '2026-10-03': '개천절', '2026-10-09': '한글날' });
    expect(fetchYear).not.toHaveBeenCalled();
  });

  it('오래된 캐시면 다시 받아 그 연도를 통째로 바꾸고 받은 시각을 남긴다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(NOW.getTime() - FRESH_MS - 1) } as never);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never);
    fetchYear.mockResolvedValueOnce({ '2026-10-03': '개천절', '2026-10-09': '한글날', '2026-10-10': '임시공휴일' });

    const map = await getNationalHolidays(2026, { fetchYear, now: () => NOW });

    expect(map['2026-10-10']).toBe('임시공휴일');
    expect(vi.mocked(prisma.holiday.deleteMany).mock.calls[0]![0]).toEqual({ where: { year: 2026 } });
    expect(vi.mocked(prisma.holiday.createMany).mock.calls[0]![0]!.data).toHaveLength(3);
    expect(vi.mocked(prisma.holidayYear.upsert).mock.calls[0]![0]).toMatchObject({ where: { year: 2026 }, update: { fetchedAt: NOW } });
  });

  it('처음 보는 연도는 받아서 채운다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce([] as never);
    fetchYear.mockResolvedValueOnce({ '2027-01-01': '1월1일' });

    expect(await getNationalHolidays(2027, { fetchYear, now: () => NOW })).toEqual({ '2027-01-01': '1월1일' });
  });

  it('0건인 연도(발표 전)는 하루 지나면 다시 본다 — 7일을 기다리지 않는다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2028, fetchedAt: new Date(NOW.getTime() - EMPTY_FRESH_MS - 1) } as never);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce([] as never);
    fetchYear.mockResolvedValueOnce({});

    await getNationalHolidays(2028, { fetchYear, now: () => NOW });

    expect(fetchYear).toHaveBeenCalledWith(2028);
  });

  it('외부 API 가 실패하면 오래됐어도 PG 값을 준다 — 갱신하지 않는다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(0) } as never);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never);
    fetchYear.mockRejectedValueOnce(new Error('timeout'));

    expect(await getNationalHolidays(2026, { fetchYear, now: () => NOW })).toEqual({ '2026-10-03': '개천절', '2026-10-09': '한글날' });
    expect(prisma.holiday.deleteMany).not.toHaveBeenCalled();
  });

  it('외부 API 도 실패하고 PG 에도 없으면 502', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce([] as never);
    fetchYear.mockRejectedValueOnce(new Error('timeout'));

    await expect(getNationalHolidays(2026, { fetchYear, now: () => NOW })).rejects.toMatchObject({ status: 502 });
  });
});

// 2026-10-16 운영에서 Cloud Run 이 apis.data.go.kr 에 연결하지 못했다(매번 10초 ConnectTimeout).
// 캐시가 오래되면 공휴일 요청마다 10초씩 기다리게 되므로, 짧게 끊고 한동안 다시 묻지 않는다.
describe('공공데이터 장애 — 짧게 끊고 한동안 다시 묻지 않는다', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('공공데이터 요청에 타임아웃 신호를 건다(기본 10초 연결 대기를 기다리지 않는다)', async () => {
    expect(FETCH_TIMEOUT_MS).toBeLessThanOrEqual(5_000);
    vi.stubEnv('HOLIDAY_API_KEY', 'test-key');
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => publicBody('') });
    vi.stubGlobal('fetch', fetchMock);

    await fetchPublicHolidays(2026);

    expect(fetchMock.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('실패한 뒤 RETRY_AFTER_MS 동안은 외부 API 를 다시 부르지 않고 PG 값을 바로 준다', async () => {
    for (let i = 0; i < 2; i++) {
      vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(0) } as never);
      vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never);
    }
    fetchYear.mockRejectedValueOnce(new Error('timeout'));

    await getNationalHolidays(2026, { fetchYear, now: () => NOW });
    const again = await getNationalHolidays(2026, { fetchYear, now: () => new Date(NOW.getTime() + RETRY_AFTER_MS - 1) });

    expect(fetchYear).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ '2026-10-03': '개천절', '2026-10-09': '한글날' });
  });

  it('RETRY_AFTER_MS 가 지나면 다시 시도한다', async () => {
    for (let i = 0; i < 2; i++) {
      vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(0) } as never);
      vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never);
    }
    fetchYear.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ '2026-10-03': '개천절' });

    await getNationalHolidays(2026, { fetchYear, now: () => NOW });
    await getNationalHolidays(2026, { fetchYear, now: () => new Date(NOW.getTime() + RETRY_AFTER_MS) });

    expect(fetchYear).toHaveBeenCalledTimes(2);
  });

  it('PG 에도 없으면 쉬는 동안 곧바로 502 — 요청마다 외부 API 를 기다리지 않는다', async () => {
    for (let i = 0; i < 2; i++) {
      vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce(null);
      vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce([] as never);
    }
    fetchYear.mockRejectedValueOnce(new Error('timeout'));

    await expect(getNationalHolidays(2026, { fetchYear, now: () => NOW })).rejects.toMatchObject({ status: 502 });
    await expect(getNationalHolidays(2026, { fetchYear, now: () => NOW })).rejects.toMatchObject({ status: 502 });
    expect(fetchYear).toHaveBeenCalledTimes(1);
  });

  it('쉬는 기간은 연도별이다 — 2026 실패가 2027 조회를 막지 않는다', async () => {
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce({ year: 2026, fetchedAt: new Date(0) } as never).mockResolvedValueOnce(null);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce(ROWS as never).mockResolvedValueOnce([] as never);
    fetchYear.mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({ '2027-01-01': '1월1일' });

    await getNationalHolidays(2026, { fetchYear, now: () => NOW });
    expect(await getNationalHolidays(2027, { fetchYear, now: () => NOW })).toEqual({ '2027-01-01': '1월1일' });
  });
});

describe('parsePublicHolidayResponse', () => {
  it('공휴일(isHoliday=Y)만 YYYY-MM-DD 로 추린다 — 하나면 객체로 와도 된다', () => {
    expect(parsePublicHolidayResponse(publicBody({ item: [
      { isHoliday: 'Y', locdate: 20261003, dateName: '개천절' },
      { isHoliday: 'N', locdate: 20261005, dateName: '평일' },
    ] }))).toEqual({ '2026-10-03': '개천절' });
    expect(parsePublicHolidayResponse(publicBody({ item: { isHoliday: 'Y', locdate: '20261009', dateName: '한글날' } })))
      .toEqual({ '2026-10-09': '한글날' });
  });

  it('결과가 없으면(items 가 빈 문자열) 빈 맵', () => {
    expect(parsePublicHolidayResponse(publicBody(''))).toEqual({});
  });

  it('결과 코드가 정상이 아니면 던진다 — 오류를 "공휴일 0건"으로 캐시하지 않는다', () => {
    expect(() => parsePublicHolidayResponse(publicBody('', '30'))).toThrow();
    expect(() => parsePublicHolidayResponse({ error: 'x' })).toThrow();
  });
});

describe('GET /api/holidays', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('연도별 공휴일 맵을 준다 (외부 API 는 HOLIDAY_API_KEY 로 부른다)', async () => {
    vi.stubEnv('HOLIDAY_API_KEY', 'test-key');
    vi.mocked(prisma.holidayYear.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.holiday.findMany).mockResolvedValueOnce([] as never);
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => publicBody({ item: { isHoliday: 'Y', locdate: 20261225, dateName: '기독탄신일' } }) });
    vi.stubGlobal('fetch', fetchMock);

    const res = await request(makeApp()).get('/api/holidays?year=2026');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ '2026-12-25': '기독탄신일' });
    expect(String(fetchMock.mock.calls[0]![0])).toContain('solYear=2026');
    vi.unstubAllEnvs();
  });

  it('연도가 범위를 벗어나면 400', async () => {
    expect((await request(makeApp()).get('/api/holidays?year=1999')).status).toBe(400);
    expect((await request(makeApp()).get('/api/holidays')).status).toBe(400);
  });
});

describe('기관 휴일 /api/holidays/custom', () => {
  it('기관 직원은 자기 기관 휴일을 날짜순으로 본다', async () => {
    vi.mocked(prisma.customHoliday.findMany).mockResolvedValueOnce([] as never);
    const res = await request(makeApp('employee')).get('/api/holidays/custom');
    expect(res.status).toBe(200);
    const arg = vi.mocked(prisma.customHoliday.findMany).mock.calls[0]![0]!;
    expect(arg.where).toEqual({ organizationId: 'org1' });
    expect(arg.orderBy).toEqual({ date: 'asc' });
  });

  it('관리자는 추가할 수 있다', async () => {
    vi.mocked(prisma.customHoliday.create).mockResolvedValueOnce({ id: 'h1' } as never);
    const res = await request(makeApp('admin')).post('/api/holidays/custom').send({ date: '2026-11-02', name: ' 창립기념일 ' });
    expect(res.status).toBe(201);
    expect(vi.mocked(prisma.customHoliday.create).mock.calls[0]![0]!.data).toEqual({ organizationId: 'org1', date: '2026-11-02', name: '창립기념일' });
  });

  it('같은 날짜가 이미 있으면 409', async () => {
    vi.mocked(prisma.customHoliday.create).mockRejectedValueOnce(Object.assign(new Error('u'), { code: 'P2002' }));
    const res = await request(makeApp('admin')).post('/api/holidays/custom').send({ date: '2026-11-02', name: '창립기념일' });
    expect(res.status).toBe(409);
  });

  it('관리자가 아니면 추가·삭제할 수 없다 (예전 rules 와 같다)', async () => {
    expect((await request(makeApp('teamLeader')).post('/api/holidays/custom').send({ date: '2026-11-02', name: 'x' })).status).toBe(403);
    expect((await request(makeApp('employee')).delete('/api/holidays/custom/h1')).status).toBe(403);
    expect(prisma.customHoliday.create).not.toHaveBeenCalled();
    expect(prisma.customHoliday.deleteMany).not.toHaveBeenCalled();
  });

  it('삭제는 자기 기관 조건으로 하고, 없으면 404', async () => {
    vi.mocked(prisma.customHoliday.deleteMany).mockResolvedValueOnce({ count: 1 } as never);
    expect((await request(makeApp('admin')).delete('/api/holidays/custom/h1')).status).toBe(204);
    expect(vi.mocked(prisma.customHoliday.deleteMany).mock.calls[0]![0]!.where).toEqual({ id: 'h1', organizationId: 'org1' });

    vi.mocked(prisma.customHoliday.deleteMany).mockResolvedValueOnce({ count: 0 } as never);
    expect((await request(makeApp('admin')).delete('/api/holidays/custom/h-of-org2')).status).toBe(404);
  });

  it('날짜 형식이 틀리면 400', async () => {
    expect((await request(makeApp('admin')).post('/api/holidays/custom').send({ date: '2026/11/02', name: 'x' })).status).toBe(400);
  });
});
