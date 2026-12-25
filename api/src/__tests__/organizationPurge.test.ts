import { describe, it, expect, vi, beforeEach } from 'vitest';

// 기관 영구 삭제 = 데이터 파기. 순서(FK RESTRICT)·기관 격리·상태 가드·묘비·외부 정리·
// 감사 로그를 본다. 실제 DB로 "다른 기관은 1행도 줄지 않는다"는
// integration/organizationPurge.integration.test.ts 가 본다.
const TABLES = [
  'performanceRecord', 'counselingRecord', 'programEnrollment', 'clientStatusChange', 'client',
  'category', 'categoryYearPolicy', 'partnerOrganization', 'partnerType', 'adminDistrict',
  'incomeBracket', 'preRegisteredEmployee', 'team', 'performanceChangeLog', 'mealServiceLog', 'customHoliday', 'inAppNotification', 'orgNoticeRecipient', 'orgNotice',
] as const;

const callOrder: string[] = [];

vi.mock('../lib/prisma.js', () => {
  const model = (name: string) => ({
    deleteMany: vi.fn(async () => { callOrder.push(name); return { count: 2 }; }),
    count: vi.fn(async () => 3),
  });
  return {
    prisma: {
      ...Object.fromEntries(
        ['performanceRecord', 'counselingRecord', 'programEnrollment', 'clientStatusChange', 'client',
          'category', 'categoryYearPolicy', 'partnerOrganization', 'partnerType', 'adminDistrict',
          'incomeBracket', 'preRegisteredEmployee', 'team', 'performanceChangeLog', 'mealServiceLog', 'customHoliday', 'inAppNotification', 'orgNoticeRecipient', 'orgNotice'].map((m) => [m, model(m)]),
      ),
      organization: { findUnique: vi.fn(), update: vi.fn() },
      user: { findMany: vi.fn(), count: vi.fn(async () => 2) },
      auditLog: { create: vi.fn() },
      $transaction: vi.fn(),
    },
  };
});

const mirrorOrgDelete = vi.fn();
vi.mock('../services/organizationService.js', () => ({
  mirrorOrgDelete: (...a: unknown[]) => mirrorOrgDelete(...a),
}));

const deleteFiles = vi.fn();
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({ bucket: () => ({ deleteFiles }) }),
}));

const firestoreQueries: Array<{ collection: string; field: string; value: unknown }> = [];
vi.mock('firebase-admin/firestore', () => ({
  getFirestore: () => ({
    collection: (collection: string) => ({
      where: (field: string, _op: string, value: unknown) => {
        firestoreQueries.push({ collection, field, value });
        return { limit: () => ({ get: async () => ({ empty: true, docs: [] }) }) };
      },
    }),
    batch: () => ({ delete: vi.fn(), commit: vi.fn() }),
  }),
}));

import { prisma } from '../lib/prisma.js';
import { purgeOrganizationData, previewOrganizationPurge } from '../services/organizationPurgeService.js';

const removeMember = vi.fn(async () => true);

function mockOrg(status: string, purgedAt: Date | null = null) {
  vi.mocked(prisma.organization.findUnique).mockResolvedValue({ id: 'o1', name: '행복복지관', status, purgedAt } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  callOrder.length = 0;
  firestoreQueries.length = 0;
  mirrorOrgDelete.mockResolvedValue(undefined);
  deleteFiles.mockResolvedValue(undefined);
  vi.mocked(prisma.$transaction).mockImplementation((cb: never) =>
    (cb as unknown as (tx: typeof prisma) => unknown)(prisma) as never);
  vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: 'u1' }, { id: 'u2' }] as never);
  vi.mocked(prisma.organization.update).mockResolvedValue({} as never);
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
});

describe('상태 가드', () => {
  it.each(['approved', 'pending'])('%s 기관은 파기하지 않는다 — 먼저 삭제(유예)해야 한다', async (status) => {
    mockOrg(status);
    await expect(purgeOrganizationData('o1', removeMember, 'sa')).rejects.toMatchObject({ status: 409 });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(removeMember).not.toHaveBeenCalled();
  });

  it('없는 기관은 404', async () => {
    vi.mocked(prisma.organization.findUnique).mockResolvedValue(null as never);
    await expect(purgeOrganizationData('o1', removeMember, 'sa')).rejects.toMatchObject({ status: 404 });
  });

  it.each(['deleted', 'rejected'])('%s 기관은 파기한다', async (status) => {
    mockOrg(status);
    await expect(purgeOrganizationData('o1', removeMember, 'sa')).resolves.toMatchObject({ ok: true });
  });
});

describe('PostgreSQL 파기', () => {
  it('모든 기관 데이터 표를 그 기관으로만 좁혀 지운다', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa');

    for (const t of TABLES) {
      const fn = (prisma as unknown as Record<string, { deleteMany: ReturnType<typeof vi.fn> }>)[t]!.deleteMany;
      expect(fn, t).toHaveBeenCalledWith({ where: { organizationId: 'o1' } });
    }
  });

  it('FK RESTRICT 순서 — 자식이 부모보다 먼저 지워진다', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa');

    const before = (a: string, b: string) => expect(callOrder.indexOf(a), `${a} → ${b}`).toBeLessThan(callOrder.indexOf(b));
    before('performanceRecord', 'client');
    before('performanceRecord', 'category');
    before('counselingRecord', 'client');
    before('programEnrollment', 'category');
    before('programEnrollment', 'client');
    before('partnerOrganization', 'partnerType');
    before('performanceRecord', 'partnerOrganization');
    // 사전 등록 → 팀 복합 FK 가 NO ACTION
    before('preRegisteredEmployee', 'team');
  });

  it('기관 행은 이름만 남긴 묘비가 된다 — 신청자·대표자 개인정보 칸을 비운다', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa');

    const arg = vi.mocked(prisma.organization.update).mock.calls[0]![0] as { where: { id: string }; data: Record<string, unknown> };
    expect(arg.where).toEqual({ id: 'o1' });
    for (const k of ['address', 'phone', 'applicantEmail', 'applicantName', 'applicantPhone', 'representativeName', 'adminEmail', 'uniqueNumber', 'uniqueNumberImageUrl', 'inviteCode']) {
      expect(arg.data[k], k).toBeNull();
    }
    expect(arg.data.purgedAt).toBeInstanceOf(Date);
    expect(arg.data).not.toHaveProperty('name');
  });

  it('직원은 지우지 않고 소속만 푼다(PG 파기보다 먼저)', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa');
    expect(removeMember).toHaveBeenCalledTimes(2);
    expect(vi.mocked(prisma.user.findMany).mock.calls[0]![0]).toMatchObject({ where: { organizationId: 'o1' } });
  });
});

describe('Firestore·Storage 정리', () => {
  it('기관 문서(하위 컬렉션 포함)·급식 일지·알림·증빙·급식 사진을 지운다', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa');

    expect(mirrorOrgDelete).toHaveBeenCalledWith('o1');
    expect(firestoreQueries).toEqual(expect.arrayContaining([
      { collection: 'mealServiceLogs', field: 'organizationId', value: 'o1' },
      { collection: 'notifications', field: 'organizationId', value: 'o1' },
    ]));
    expect(deleteFiles).toHaveBeenCalledWith({ prefix: 'organizations/o1/' });
    expect(deleteFiles).toHaveBeenCalledWith({ prefix: 'mealServicePhotos/o1/' });
  });

  it('외부 정리가 실패해도 PG 파기는 되돌리지 않고, 실패 단계를 알려준다', async () => {
    mockOrg('deleted');
    deleteFiles.mockRejectedValueOnce(new Error('403'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await purgeOrganizationData('o1', removeMember, 'sa');

    expect(res.ok).toBe(false);
    expect(res.externalFailures).toEqual(['storage:organizations']);
    expect(prisma.organization.update).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('이미 파기된 기관에 다시 부르면 남은 것을 지운다(멱등 재실행)', async () => {
    mockOrg('deleted', new Date('2026-10-01'));
    await expect(purgeOrganizationData('o1', removeMember, 'sa')).resolves.toMatchObject({ ok: true });
    const meta = (vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: { metadata: Record<string, unknown> } }).data.metadata;
    expect(meta.rerun).toBe(true);
  });
});

describe('감사 로그', () => {
  it('누가 어느 기관을 파기했고 표별 몇 건이 사라졌는지 남긴다 — 값은 남기지 않는다', async () => {
    mockOrg('deleted');
    await purgeOrganizationData('o1', removeMember, 'sa-uid');

    const data = (vi.mocked(prisma.auditLog.create).mock.calls[0]![0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({
      action: 'ORGANIZATION_PURGE',
      actorUid: 'sa-uid',
      organizationId: null,
      targetType: 'Organization',
      targetId: 'o1',
      targetCount: TABLES.length * 2,
    });
    const meta = data.metadata as { deleted: Record<string, number>; removedMembers: number };
    expect(meta.deleted.clients).toBe(2);
    expect(meta.removedMembers).toBe(2);
  });
});

describe('미리보기', () => {
  it('실적은 삭제분까지 세고, 지우지 않는다', async () => {
    mockOrg('deleted');
    const res = await previewOrganizationPurge('o1');

    expect(res.counts.performanceRecords).toBe(6); // 활성 3 + 삭제분 3
    expect(res.members).toBe(2);
    const calls = vi.mocked((prisma as unknown as { performanceRecord: { count: ReturnType<typeof vi.fn> } }).performanceRecord.count).mock.calls;
    expect(calls[1]![0]).toEqual({ where: { organizationId: 'o1', deletedAt: { not: null } } });
    expect(callOrder).toEqual([]);
  });

  it('승인된 기관은 미리보기도 막는다', async () => {
    mockOrg('approved');
    await expect(previewOrganizationPurge('o1')).rejects.toMatchObject({ status: 409 });
  });
});
