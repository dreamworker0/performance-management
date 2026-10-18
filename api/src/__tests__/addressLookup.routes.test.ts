import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

// ── Mocks ──────────────────────────────────────────────────────
// prisma는 인증 실패 경로에선 도달하지 않지만, 라우터 import 시 실제 DB 연결을 막기 위해 mock.
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    adminDistrict: { findFirst: vi.fn(), create: vi.fn() },
  },
}));

// 에러 클래스(instanceof 판정에 필요)는 실제 구현을 쓰고, 조회 함수만 stub로 교체.
vi.mock('../lib/kakaoAddress.js', async (importActual) => {
  const actual = await importActual<typeof import('../lib/kakaoAddress.js')>();
  return {
    ...actual,
    resolveAddressToAdminDong: vi.fn(),
  };
});

import router from '../routes/addressLookup.js';
import { errorHandler } from '../middleware/errorHandler.js';
import { logger } from '../lib/logger.js';
import { resolveAddressToAdminDong, KakaoApiAuthError } from '../lib/kakaoAddress.js';
import { prisma } from '../lib/prisma.js';
import type { Role } from '../middleware/auth.js';

// 테스트용 가짜 키 — 리터럴 시크릿으로 오인되지 않도록 조각을 합쳐서 만든다.
const FAKE_KEY = ['kakao', 'fixture', 'not', 'real'].join('-'); // "kakao-fixture-not-real"
const FAKE_KEY_PREFIX = FAKE_KEY.slice(0, 8); // 라우트가 노출하던 앞 8자
const KAKAO_RAW_DETAIL = 'kakao-raw-detail-xyz'; // Kakao 응답 원문(민감/내부)

function makeApp(opts: { role: Role; uid: string; organizationId: string | null }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    Object.assign(req, opts);
    next();
  });
  app.use('/api/address', router);
  app.use(errorHandler);
  return app;
}

const app = makeApp({ role: 'admin', uid: 'admin-uid', organizationId: 'org1' });

beforeEach(() => {
  vi.mocked(resolveAddressToAdminDong).mockReset();
  vi.mocked(prisma.adminDistrict.findFirst).mockReset();
  vi.mocked(prisma.adminDistrict.create).mockReset();
});

describe('GET /api/address/lookup-district — Kakao 인증 실패 응답', () => {
  it('인증 실패(503) 시 응답 본문에 API 키 접두사·길이·Kakao 원문을 노출하지 않는다', async () => {
    // 키가 설정된 상태에서 인증 실패를 재현 — 수정 전이라면 응답에 키 접두사가 실린다.
    process.env.KAKAO_REST_API_KEY = FAKE_KEY;
    vi.mocked(resolveAddressToAdminDong).mockRejectedValueOnce(
      new KakaoApiAuthError(KAKAO_RAW_DETAIL),
    );

    const res = await request(app).get('/api/address/lookup-district?address=testaddr');

    expect(res.status).toBe(503);

    // 민감 정보 필드가 응답 본문에 없어야 한다.
    expect(res.body).not.toHaveProperty('keyPrefix');
    expect(res.body).not.toHaveProperty('keyLength');
    expect(res.body).not.toHaveProperty('kakaoDetail');

    // 직렬화된 응답 어디에도 키 접두사·Kakao 원문 문자열이 실리지 않는다.
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(FAKE_KEY_PREFIX);
    expect(raw).not.toContain(KAKAO_RAW_DETAIL);

    // 사용자용 안내 메시지는 유지된다.
    expect(res.body.error).toContain('Kakao');
  });

  it('서버 로그에도 API 키 접두사·길이를 남기지 않는다', async () => {
    // 응답 본문만 검사하고 있어, 라우트가 콘솔에 찍던 "키 길이 / 앞 8자"는 그대로였다.
    // Cloud Logging에 접근 가능한 사람에게 키 접두사가 노출된다.
    process.env.KAKAO_REST_API_KEY = FAKE_KEY;
    vi.mocked(resolveAddressToAdminDong).mockRejectedValueOnce(
      new KakaoApiAuthError(KAKAO_RAW_DETAIL),
    );
    // 라우트는 구조화 로거를 쓴다(lib/logger.ts). requestContext를 거치지 않은
    // 이 테스트에서는 getLogger가 전역 로거로 떨어지므로 그쪽을 관찰한다.
    const errorLog = vi.spyOn(logger, 'error').mockImplementation(() => {});

    await request(app).get('/api/address/lookup-district').query({ address: '서울시 중구 1' });

    const printed = JSON.stringify(errorLog.mock.calls);
    expect(printed).not.toContain(FAKE_KEY_PREFIX);
    expect(printed).not.toContain(`"keyLength":${FAKE_KEY.length}`);
    // 진단에 필요한 최소 정보 — 키가 설정돼 있는지 여부만 남긴다.
    expect(printed).toContain('"keyConfigured":true');
    errorLog.mockRestore();
  });
});

describe('GET /api/address/lookup-district — 조회는 마스터를 만들지 않는다', () => {
  // 2026-10-17 권한 감사 #9 — GET 인데 모든 역할에게 행정동 마스터 행을 만들어 줬다.
  // 행정동은 이용자 프로필을 저장할 때(PUT /clients/:id/profile 의 adminDistrictName) 만들어진다.
  const RESOLVED = {
    adminDongName: '구월3동',
    legalDongName: '구월동',
    sigungu: '남동구',
    sido: '인천',
    normalizedAddress: '인천 남동구 구월동 123',
  };
  const employeeApp = makeApp({ role: 'employee', uid: 'emp-uid', organizationId: 'org1' });

  it('마스터에 같은 이름이 있으면 그 행을 돌려준다(기관 조건 포함)', async () => {
    vi.mocked(resolveAddressToAdminDong).mockResolvedValueOnce(RESOLVED as never);
    vi.mocked(prisma.adminDistrict.findFirst).mockResolvedValueOnce({ id: 'd1', name: '구월3동' } as never);

    const res = await request(employeeApp).get('/api/address/lookup-district').query({ address: '인천 남동구 구월동 123' });

    expect(res.status).toBe(200);
    expect(res.body.masterMatch).toEqual({ id: 'd1', name: '구월3동' });
    expect(prisma.adminDistrict.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org1', name: '구월3동' } }),
    );
  });

  it.each([
    ['employee', employeeApp],
    ['admin', app],
  ] as const)('마스터에 없으면 %s 에게도 masterMatch: null 이고 행을 만들지 않는다', async (_role, theApp) => {
    vi.mocked(resolveAddressToAdminDong).mockResolvedValueOnce(RESOLVED as never);
    vi.mocked(prisma.adminDistrict.findFirst).mockResolvedValueOnce(null);

    const res = await request(theApp).get('/api/address/lookup-district').query({ address: '인천 남동구 구월동 123' });

    expect(res.status).toBe(200);
    expect(res.body.kakao.adminDongName).toBe('구월3동');
    expect(res.body.masterMatch).toBeNull();
    expect(prisma.adminDistrict.create).not.toHaveBeenCalled();
  });
});
