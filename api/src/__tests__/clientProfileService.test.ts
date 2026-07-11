import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findUnique: vi.fn() },
    organization: { findUnique: vi.fn() },
    adminDistrict: { findFirst: vi.fn(), create: vi.fn() },
    incomeBracket: { findFirst: vi.fn() },
    clientProfile: { upsert: vi.fn() },
  },
  Prisma: {},
}));

// 팀 스코프 검증은 이 테스트 범위 밖 — 항상 통과로 모킹
vi.mock('../services/clientScope.js', () => ({
  isClientInTeamScope: vi.fn().mockResolvedValue(true),
}));

import { upsertClientProfile } from '../services/clientProfileService.js';
import { prisma } from '../lib/prisma.js';

const ORG = 'org1';

describe('upsertClientProfile — 참조 마스터 org 검증', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.client.findUnique).mockResolvedValue({ id: 'c1', organizationId: ORG } as never);
    vi.mocked(prisma.clientProfile.upsert).mockResolvedValue({ clientId: 'c1' } as never);
  });

  it('타 기관 incomeBracketId를 지정하면 404를 던지고 저장하지 않는다', async () => {
    // org 스코프 조회로는 타 기관 소득분위가 검색되지 않음
    vi.mocked(prisma.incomeBracket.findFirst).mockResolvedValueOnce(null);

    await expect(
      upsertClientProfile(ORG, 'c1', 'admin', 'u1', null, { incomeBracketId: 'other-org-bracket' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.clientProfile.upsert).not.toHaveBeenCalled();
  });

  it('같은 기관 incomeBracketId는 정상 저장된다', async () => {
    vi.mocked(prisma.incomeBracket.findFirst).mockResolvedValueOnce({ id: 'b1' } as never);

    await upsertClientProfile(ORG, 'c1', 'admin', 'u1', null, { incomeBracketId: 'b1' });
    expect(prisma.clientProfile.upsert).toHaveBeenCalledTimes(1);
  });

  it('이름 없이 직접 준 타 기관 adminDistrictId를 차단한다', async () => {
    vi.mocked(prisma.adminDistrict.findFirst).mockResolvedValueOnce(null);

    await expect(
      upsertClientProfile(ORG, 'c1', 'admin', 'u1', null, { adminDistrictId: 'other-org-district' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(prisma.clientProfile.upsert).not.toHaveBeenCalled();
  });

  it('incomeBracketId를 null로 해제하면 조회 없이 통과한다', async () => {
    await upsertClientProfile(ORG, 'c1', 'admin', 'u1', null, { incomeBracketId: null });
    expect(prisma.incomeBracket.findFirst).not.toHaveBeenCalled();
    expect(prisma.clientProfile.upsert).toHaveBeenCalledTimes(1);
  });

  it('adminDistrictName으로 해소하는 경로는 income만 검증하고 정상 저장한다', async () => {
    vi.mocked(prisma.adminDistrict.findFirst).mockResolvedValueOnce({ id: 'd1' } as never);

    await upsertClientProfile(ORG, 'c1', 'admin', 'u1', null, { adminDistrictName: '행복동' });
    // 이름 해소 경로에서는 raw adminDistrictId 검증을 건너뛴다(resolvedDistrictId !== undefined)
    expect(prisma.clientProfile.upsert).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.clientProfile.upsert).mock.calls[0][0] as { create: { adminDistrictId?: string } };
    expect(arg.create.adminDistrictId).toBe('d1');
  });
});
