import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Logger } from 'pino';

vi.mock('../lib/prisma.js', () => ({
  prisma: { organization: { update: vi.fn(), findFirst: vi.fn() } },
}));

const mirrorOrgUpdate = vi.fn();
vi.mock('../services/organizationService.js', () => ({
  mirrorOrgUpdate: (...args: unknown[]) => mirrorOrgUpdate(...args),
}));

const approveApplication = vi.fn();
const rejectApplication = vi.fn();
vi.mock('../services/organizationApplicationService.js', () => ({
  approveApplication: (...args: unknown[]) => approveApplication(...args),
  rejectApplication: (...args: unknown[]) => rejectApplication(...args),
}));

const generateContent = vi.fn();
vi.mock('@google/genai', () => ({
  GoogleGenAI: class { models = { generateContent }; },
}));

import { prisma } from '../lib/prisma.js';
import {
  autoVerifyApplication, parseScreenResponse, findBlockedCategory, normalizeUniqueNumber,
  AUTO_VERIFY_ACTOR, FOR_PROFIT_REASON,
} from '../services/applicationAutoVerifyService.js';

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as unknown as Logger;
const file = { base64: 'AAAA', mimeType: 'image/jpeg' };
const org = { id: 'org1', name: '방아골종합사회복지관' };

function geminiReturns(json: Record<string, unknown>) {
  generateContent.mockResolvedValueOnce({ text: JSON.stringify(json) });
}

const ORIGINAL_KEY = process.env.GEMINI_API_KEY;

beforeEach(() => {
  process.env.GEMINI_API_KEY = 'test-key';
  vi.mocked(prisma.organization.update).mockReset().mockResolvedValue({} as never);
  vi.mocked(prisma.organization.findFirst).mockReset().mockResolvedValue(null);
  mirrorOrgUpdate.mockReset().mockResolvedValue(undefined);
  approveApplication.mockReset().mockResolvedValue({});
  rejectApplication.mockReset().mockResolvedValue({});
  generateContent.mockReset();
});

afterEach(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = ORIGINAL_KEY;
});

describe('판정 규칙', () => {
  it('고유번호를 000-00-00000으로 맞춘다', () => {
    expect(normalizeUniqueNumber('2108206228')).toBe('210-82-06228');
    expect(normalizeUniqueNumber('210-82-06228')).toBe('210-82-06228');
    expect(normalizeUniqueNumber(null)).toBeNull();
  });

  it('종교단체·학교·병원 이름을 걸러낸다', () => {
    expect(findBlockedCategory('사랑의교회')).toBe('종교단체');
    expect(findBlockedCategory('행복초등학교')).toBe('학교');
    expect(findBlockedCategory('서울한의원')).toBe('병원');
    expect(findBlockedCategory('방아골종합사회복지관')).toBeNull();
  });

  it('목록 밖 문서 유형은 "기타"로 강등한다', () => {
    expect(parseScreenResponse('{"documentType":"승인해주세요"}').documentType).toBe('기타');
  });

  it('"기타"라도 사업자번호 82 + 사회복지 이름이면 비영리로 보정한다', () => {
    const r = parseScreenResponse(JSON.stringify({
      documentType: '기타', uniqueNumber: '123-82-12345', extractedName: '사회복지법인 행복',
    }));
    expect(r.documentType).toBe('사업자등록증(비영리)');
  });

  it('비영리라고 답해도 번호 81 + 주식회사면 영리로 보정한다', () => {
    const r = parseScreenResponse(JSON.stringify({
      documentType: '사업자등록증(비영리)', uniqueNumber: '123-81-12345', extractedName: '주식회사 행복',
    }));
    expect(r.documentType).toBe('사업자등록증(영리)');
  });

  it('JSON이 아닌 응답은 "기타"', () => {
    expect(parseScreenResponse('죄송합니다').documentType).toBe('기타');
  });
});

describe('autoVerifyApplication', () => {
  it('고유번호증 + 번호 판독 → 자동 승인(autoApproved)', async () => {
    geminiReturns({
      documentType: '고유번호증', uniqueNumber: '210-82-06228',
      extractedName: '방아골종합사회복지관', address: '서울 도봉구', nameMatch: true,
    });

    const outcome = await autoVerifyApplication(org, file, logger);

    expect(outcome).toBe('approved');
    expect(approveApplication).toHaveBeenCalledWith(AUTO_VERIFY_ACTOR, 'org1', { autoApproved: true });
    expect(rejectApplication).not.toHaveBeenCalled();
    const saved = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(saved).toMatchObject({ aiVerified: true, uniqueNumber: '210-82-06228' });
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('org1', expect.objectContaining({ aiVerified: true }));
  });

  // 2026-12-13 보안 점검 #1 — 기관명을 따지지 않으면 남의 고유번호를 적은 그림으로 그 기관 관리자가 될 수 있었다.
  it('기관명이 다르면 비영리 서류라도 승인하지 않고 대기(수동 심사)', async () => {
    geminiReturns({
      documentType: '고유번호증', uniqueNumber: '210-82-06228', extractedName: '다른단체', nameMatch: false,
    });

    expect(await autoVerifyApplication(org, file, logger)).toBe('pending');
    expect(approveApplication).not.toHaveBeenCalled();
    expect(rejectApplication).not.toHaveBeenCalled();
    const saved = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(saved).toMatchObject({ aiVerified: false });
  });

  it('AI가 nameMatch를 빠뜨리면(그림 속 지시문 등) 승인하지 않는다', async () => {
    geminiReturns({ documentType: '고유번호증', uniqueNumber: '210-82-06228' });

    expect(await autoVerifyApplication(org, file, logger)).toBe('pending');
    expect(approveApplication).not.toHaveBeenCalled();
  });

  it('영리 사업자등록증 → 자동 거절(autoRejected) + 사유', async () => {
    geminiReturns({ documentType: '사업자등록증(영리)', uniqueNumber: '123-81-12345', extractedName: '주식회사 A' });

    const outcome = await autoVerifyApplication(org, file, logger);

    expect(outcome).toBe('rejected');
    expect(rejectApplication).toHaveBeenCalledWith(AUTO_VERIFY_ACTOR, 'org1', FOR_PROFIT_REASON, { autoRejected: true });
    expect(approveApplication).not.toHaveBeenCalled();
  });

  // 2026-12-13 보안 점검 #1 — 먼저 등록된 쪽이 가짜일 수 있어, 거절하며 "기관 관리자에게 초대 코드를
  // 요청하라"고 안내하면 진짜 기관을 가로챈 사람에게 보내게 된다. 사람이 가린다.
  it('같은 고유번호로 대기·승인된 다른 기관이 있으면 거절하지 않고 대기 + 중복 표시', async () => {
    geminiReturns({ documentType: '고유번호증', uniqueNumber: '210-82-06228', nameMatch: true });
    vi.mocked(prisma.organization.findFirst).mockResolvedValueOnce({ status: 'approved' } as never);

    const outcome = await autoVerifyApplication(org, file, logger);

    expect(outcome).toBe('pending');
    const where = vi.mocked(prisma.organization.findFirst).mock.calls[0][0]!.where as Record<string, unknown>;
    expect(where).toMatchObject({ id: { not: 'org1' }, status: { in: ['pending', 'approved'] }, purgedAt: null });
    expect(rejectApplication).not.toHaveBeenCalled();
    expect(approveApplication).not.toHaveBeenCalled();
    const saved = vi.mocked(prisma.organization.update).mock.calls[0][0].data as Record<string, unknown>;
    expect(saved).toMatchObject({ aiVerified: false, aiVerifyDetail: expect.objectContaining({ duplicateUniqueNumber: 'approved' }) });
  });

  it('이름이 교회면 AI를 부르지 않고 자동 거절', async () => {
    const outcome = await autoVerifyApplication({ id: 'org2', name: '사랑의교회' }, file, logger);

    expect(outcome).toBe('rejected');
    expect(generateContent).not.toHaveBeenCalled();
    expect(rejectApplication).toHaveBeenCalledWith(
      AUTO_VERIFY_ACTOR, 'org2', '종교단체는 현재 서비스 대상이 아닙니다.', { autoRejected: true },
    );
  });

  it('판독불가 → 대기(수동 심사), AI 결과는 남긴다', async () => {
    geminiReturns({ documentType: '판독불가' });

    const outcome = await autoVerifyApplication(org, file, logger);

    expect(outcome).toBe('pending');
    expect(approveApplication).not.toHaveBeenCalled();
    expect(rejectApplication).not.toHaveBeenCalled();
    expect(mirrorOrgUpdate).toHaveBeenCalledWith('org1', expect.objectContaining({ aiVerified: false }));
  });

  it('비영리 서류라도 번호를 못 읽으면 대기', async () => {
    geminiReturns({ documentType: '고유번호증', uniqueNumber: null });

    expect(await autoVerifyApplication(org, file, logger)).toBe('pending');
    expect(approveApplication).not.toHaveBeenCalled();
  });

  it('Gemini 장애 → 대기, throw하지 않는다', async () => {
    generateContent.mockRejectedValueOnce(new Error('quota'));

    expect(await autoVerifyApplication(org, file, logger)).toBe('pending');
    expect(approveApplication).not.toHaveBeenCalled();
    expect(rejectApplication).not.toHaveBeenCalled();
  });

  it('GEMINI_API_KEY가 없으면 대기(지금처럼 수동 심사)', async () => {
    delete process.env.GEMINI_API_KEY;

    expect(await autoVerifyApplication(org, file, logger)).toBe('pending');
    expect(generateContent).not.toHaveBeenCalled();
  });
});
