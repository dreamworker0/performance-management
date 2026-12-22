/**
 * 중복 후보 묶기(findDuplicateGroups).
 *
 * 2026-09-18 현장 제보: 이름도 생년월일도 같아 보이는 두 사람이 목록에 나란히 있는데
 * 중복 정리 화면은 "이름·생년월일이 같은 이용자가 없습니다"라고 했다.
 * 화면에 같게 보이는 이름이 문자열로는 같지 않을 수 있다 —
 * 한글은 조합형(NFD)과 완성형(NFC)이 눈으로 구분되지 않고, 엑셀에서 들어온 이름에는
 * 사이 공백이나 제로폭 문자가 섞인다. 사람이 같게 읽는 것은 같게 묶는다.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { client: { findMany: vi.fn() } },
}));

import { prisma } from '../lib/prisma.js';
import { findDuplicateGroups } from '../services/clientMergeService.js';

const findMany = prisma.client.findMany as unknown as ReturnType<typeof vi.fn>;

function client(over: { id: string; name: string; birthDate: string; status?: string }) {
  return {
    id: over.id,
    clientNumber: `NO-${over.id}`,
    name: over.name,
    status: over.status ?? 'active',
    createdAt: new Date('2026-08-25'),
    profile: { birthDate: new Date(`${over.birthDate}T00:00:00.000Z`), phone: null },
    _count: { performanceRecords: 0, counselingRecords: 0 },
  };
}

beforeEach(() => {
  findMany.mockReset();
});

describe('findDuplicateGroups — 실적 건수', () => {
  it('삭제된 실적은 세지 않는다 — 병합 미리보기(planMerge)의 이전 건수와 같아야 한다', async () => {
    // soft delete 확장은 최상위 연산에만 deletedAt: null을 넣고, 중첩 _count에는 닿지 않는다.
    findMany.mockResolvedValue([]);

    await findDuplicateGroups('org1');

    const select = findMany.mock.calls[0]![0].select;
    expect(select._count.select.performanceRecords).toEqual({ where: { deletedAt: null } });
  });
});

describe('findDuplicateGroups', () => {
  it('이름과 생년월일이 같고 둘 다 활성이면 한 묶음으로 본다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한영숙', birthDate: '1960-02-15' }),
      client({ id: '2', name: '한영숙', birthDate: '1960-02-15' }),
    ]);

    const groups = await findDuplicateGroups('org1');

    expect(groups).toHaveLength(1);
    expect(groups[0]!.clients.map((c) => c.id)).toEqual(['1', '2']);
  });

  it('한 쪽 이름이 조합형(NFD)으로 저장돼 있어도 같게 본다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한영숙'.normalize('NFC'), birthDate: '1960-02-15' }),
      client({ id: '2', name: '한영숙'.normalize('NFD'), birthDate: '1960-02-15' }),
    ]);

    const groups = await findDuplicateGroups('org1');

    expect(groups).toHaveLength(1);
  });

  it('이름 사이에 공백이나 제로폭 문자가 섞여 있어도 같게 본다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한영숙', birthDate: '1960-02-15' }),
      client({ id: '2', name: '한 영숙', birthDate: '1960-02-15' }),
      client({ id: '3', name: '한영숙\u200b', birthDate: '1960-02-15' }),
    ]);

    const groups = await findDuplicateGroups('org1');

    expect(groups).toHaveLength(1);
    expect(groups[0]!.clients).toHaveLength(3);
  });

  it('보여줄 이름은 손대지 않은 원본 그대로다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한 영숙', birthDate: '1960-02-15' }),
      client({ id: '2', name: '한영숙', birthDate: '1960-02-15' }),
    ]);

    const groups = await findDuplicateGroups('org1');

    expect(groups[0]!.name).toBe('한 영숙');
  });

  it('생년월일이 다르면 동명이인으로 두고 묶지 않는다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한영숙', birthDate: '1960-02-15' }),
      client({ id: '2', name: '한영숙', birthDate: '1971-03-09' }),
    ]);

    expect(await findDuplicateGroups('org1')).toHaveLength(0);
  });

  it('이미 병합해 종결한 쪽은 다시 목록에 올리지 않는다', async () => {
    findMany.mockResolvedValue([
      client({ id: '1', name: '한영숙', birthDate: '1960-02-15' }),
      client({ id: '2', name: '한영숙', birthDate: '1960-02-15', status: 'closed' }),
    ]);

    expect(await findDuplicateGroups('org1')).toHaveLength(0);
  });
});
