import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import express from 'express';
import request from 'supertest';
import router from '../routes/holiday.js';
import { errorHandler } from '../middleware/errorHandler.js';
import type { Role } from '../middleware/auth.js';

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/holiday', router);
  app.use(errorHandler);
  return app;
}

const mockApp = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

describe('GET /api/holiday', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.HOLIDAY_API_KEY = 'mocked-api-key';
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('올바르지 않은 연도 형식(예: 202)으로 요청하면 400 에러를 반환한다', async () => {
    const res = await request(mockApp)
      .get('/api/holiday')
      .query({ solYear: '202' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  // numOfRows가 검증 없이 외부 URL에 붙어 `&serviceKey=...` 같은 파라미터를 끼워 넣을 수 있었다.
  it.each(['50&serviceKey=evil', 'abc', '0', '1000'])('numOfRows=%s 는 400으로 거부하고 외부 API를 부르지 않는다', async (numOfRows) => {
    const mockFetch = vi.fn();
    vi.stubGlobal('fetch', mockFetch);
    const res = await request(mockApp).get('/api/holiday').query({ solYear: '2026', numOfRows });
    expect(res.status).toBe(400);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('HOLIDAY_API_KEY 환경변수가 설정되어 있지 않으면 503 에러를 반환한다', async () => {
    delete process.env.HOLIDAY_API_KEY;

    const res = await request(mockApp)
      .get('/api/holiday')
      .query({ solYear: '2026' });

    expect(res.status).toBe(503);
    expect(res.body.error).toContain('공휴일 조회 서비스가 설정되지 않았습니다');
  });

  it('공공데이터 API가 정상 데이터를 반환하면 200 상태코드와 데이터를 반환한다', async () => {
    const mockHolidaysData = {
      response: {
        body: {
          items: {
            item: [
              { dateName: '신정', isHoliday: 'Y', locdate: 20260101 }
            ]
          }
        }
      }
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockHolidaysData,
    });

    vi.stubGlobal('fetch', mockFetch);

    const res = await request(mockApp)
      .get('/api/holiday')
      .query({ solYear: '2026', numOfRows: '10' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockHolidaysData);
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('solYear=2026')
    );
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('numOfRows=10')
    );
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('serviceKey=mocked-api-key')
    );
  });

  it('공공데이터 API 호출이 실패하면 (예: 500 에러) 그에 상응하는 에러를 반환한다', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });

    vi.stubGlobal('fetch', mockFetch);

    const res = await request(mockApp)
      .get('/api/holiday')
      .query({ solYear: '2026' });

    expect(res.status).toBe(500);
    expect(res.body.error).toContain('공공데이터 API 호출에 실패했습니다');
  });
});
