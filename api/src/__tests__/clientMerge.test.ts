/**
 * 중복 이용자 병합 계획(planMerge).
 *
 * 되돌리기 어려운 작업이라 **미리보기와 실행이 같은 계산**을 쓴다. 여기서 그 계산을
 * 검증한다 — 충돌 처리가 틀리면 실적이 사라지거나 두 배가 된다.
 *
 * 확정된 정책(2026-09-06):
 *  · 같은 사업·날짜·회차 실적이 양쪽에 있으면 **한 건만 남긴다.**
 *    프로그램이 원래 그 조합을 중복으로 막고 있고, 한 사람이 두 번 등록돼 생긴 중복이다.
 *  · 흡수된 쪽은 지우지 않고 종결한다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findMany: vi.fn() },
    performanceRecord: { findMany: vi.fn() },
    programEnrollment: { findMany: vi.fn() },
    counselingRecord: { count: vi.fn() },
    clientStatusChange: { count: vi.fn() },
    clientProfile: { findUnique: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from '../lib/prisma.js';
import { planMerge } from '../services/clientMergeService.js';

const m = prisma as unknown as {
  client: { findMany: ReturnType<typeof vi.fn> };
  performanceRecord: { findMany: ReturnType<typeof vi.fn> };
  programEnrollment: { findMany: ReturnType<typeof vi.fn> };
  counselingRecord: { count: ReturnType<typeof vi.fn> };
  clientStatusChange: { count: ReturnType<typeof vi.fn> };
  clientProfile: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
};

/** 기본값: 아무것도 없는 상태. 각 테스트가 필요한 것만 덮어쓴다. */
function setup(over: {
  clients?: { id: string }[];
  keepRecords?: { categoryId: string; date: Date; session: number }[];
  mergeRecords?: { id: string; categoryId: string; date: Date; session: number }[];
  keepEnrollments?: { categoryId: string }[];
  mergeEnrollments?: { id: string; categoryId: string }[];
  counseling?: number;
  statusChanges?: number;
  keepProfile?: Record<string, unknown> | null;
  mergeProfiles?: Record<string, unknown>[];
} = {}) {
  m.client.findMany.mockResolvedValue(over.clients ?? [{ id: 'keep' }, { id: 'dup' }]);
  m.performanceRecord.findMany
    .mockResolvedValueOnce(over.keepRecords ?? [])
    .mockResolvedValueOnce(over.mergeRecords ?? []);
  m.programEnrollment.findMany
    .mockResolvedValueOnce(over.keepEnrollments ?? [])
    .mockResolvedValueOnce(over.mergeEnrollments ?? []);
  m.counselingRecord.count.mockResolvedValue(over.counseling ?? 0);
  m.clientStatusChange.count.mockResolvedValue(over.statusChanges ?? 0);
  m.clientProfile.findUnique.mockResolvedValue(over.keepProfile ?? null);
  m.clientProfile.findMany.mockResolvedValue(over.mergeProfiles ?? []);
}

const D = (s: string) => new Date(`${s}T00:00:00Z`);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('planMerge — 실적', () => {
  it('겹치지 않는 실적은 전부 옮긴다', async () => {
    setup({
      keepRecords: [{ categoryId: 'cat1', date: D('2026-09-01'), session: 1 }],
      mergeRecords: [
        { id: 'r1', categoryId: 'cat1', date: D('2026-09-02'), session: 1 },
        { id: 'r2', categoryId: 'cat2', date: D('2026-09-01'), session: 1 },
      ],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    expect(plan.performanceRecordsMoved).toBe(2);
    expect(plan.performanceRecordsDropped).toBe(0);
  });

  it('같은 사업·날짜·회차가 양쪽에 있으면 한 건만 남긴다', async () => {
    setup({
      keepRecords: [{ categoryId: 'cat1', date: D('2026-09-01'), session: 1 }],
      mergeRecords: [
        { id: 'r1', categoryId: 'cat1', date: D('2026-09-01'), session: 1 }, // 충돌
        { id: 'r2', categoryId: 'cat1', date: D('2026-09-02'), session: 1 },
      ],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    expect(plan.performanceRecordsMoved).toBe(1);
    expect(plan.performanceRecordsDropped).toBe(1);
    expect(plan.collisions).toEqual([{ categoryId: 'cat1', date: '2026-09-01', session: 1 }]);
  });

  it('회차가 다르면 충돌이 아니다 — 하루 두 번 참여한 경우다', async () => {
    setup({
      keepRecords: [{ categoryId: 'cat1', date: D('2026-09-01'), session: 1 }],
      mergeRecords: [{ id: 'r1', categoryId: 'cat1', date: D('2026-09-01'), session: 2 }],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    expect(plan.performanceRecordsMoved).toBe(1);
    expect(plan.performanceRecordsDropped).toBe(0);
  });

  it('흡수 대상끼리 겹쳐도 한 건만 남긴다 (셋 이상 병합)', async () => {
    setup({
      clients: [{ id: 'keep' }, { id: 'dup1' }, { id: 'dup2' }],
      keepRecords: [],
      mergeRecords: [
        { id: 'r1', categoryId: 'cat1', date: D('2026-09-01'), session: 1 },
        { id: 'r2', categoryId: 'cat1', date: D('2026-09-01'), session: 1 }, // dup2 의 같은 기록
      ],
    });

    const plan = await planMerge('org-1', 'keep', ['dup1', 'dup2']);

    expect(plan.performanceRecordsMoved).toBe(1);
    expect(plan.performanceRecordsDropped).toBe(1);
  });
});

describe('planMerge — 등록 명단', () => {
  it('같은 사업 등록이 양쪽에 있으면 옮기지 못한다 (unique 제약)', async () => {
    setup({
      keepEnrollments: [{ categoryId: 'cat1' }],
      mergeEnrollments: [
        { id: 'e1', categoryId: 'cat1' }, // 충돌
        { id: 'e2', categoryId: 'cat2' },
      ],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    expect(plan.enrollmentsMoved).toBe(1);
    expect(plan.enrollmentsDropped).toBe(1);
  });
});

describe('planMerge — 프로필', () => {
  it('남길 쪽의 빈 칸만 채운다. 있는 값은 덮지 않는다', async () => {
    setup({
      keepProfile: { gender: 'male', birthDate: D('2015-03-02'), phone: null, address: null, note: null },
      mergeProfiles: [{ gender: 'female', phone: '010-1111-2222', address: '서울시 …', note: null }],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    // gender·birthDate 는 이미 있으니 건드리지 않는다.
    expect(plan.profileFieldsFilled).toEqual(['phone', 'address']);
  });

  it('남길 쪽에 프로필이 아예 없으면 흡수 쪽 값으로 채운다', async () => {
    setup({
      keepProfile: null,
      mergeProfiles: [{ gender: 'male', birthDate: D('2015-03-02'), phone: null }],
    });

    const plan = await planMerge('org-1', 'keep', ['dup']);

    expect(plan.profileFieldsFilled).toEqual(['gender', 'birthDate']);
  });
});

describe('planMerge — 막아야 할 것', () => {
  it('남길 사람을 병합 대상에 함께 넣으면 거부한다', async () => {
    await expect(planMerge('org-1', 'keep', ['keep'])).rejects.toThrow(/함께 넣을 수 없습니다/);
  });

  it('병합 대상이 없으면 거부한다', async () => {
    await expect(planMerge('org-1', 'keep', [])).rejects.toThrow(/한 명 이상/);
  });

  it('다른 기관 이용자가 섞이면 거부한다 (절대 규칙 1)', async () => {
    // 두 명을 요청했는데 이 기관에서는 하나만 찾힌다.
    m.client.findMany.mockResolvedValue([{ id: 'keep' }]);

    await expect(planMerge('org-1', 'keep', ['남의기관'])).rejects.toThrow(/기관에 속하지 않은/);
  });

  it('조회를 기관으로 좁힌다', async () => {
    setup();
    await planMerge('org-1', 'keep', ['dup']);

    expect(m.client.findMany.mock.calls[0]![0].where.organizationId).toBe('org-1');
    expect(m.performanceRecord.findMany.mock.calls[0]![0].where.organizationId).toBe('org-1');
  });
});
