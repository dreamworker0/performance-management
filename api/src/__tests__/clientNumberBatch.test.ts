import { describe, it, expect, vi, beforeEach } from 'vitest';

// 배치 생성은 기존 번호를 한 번만 읽어 메모리에서 대조한다 —
// 행마다 DB를 왕복하던 것이 대량 등록 타임아웃의 원인이었다.
vi.mock('../lib/prisma.js', () => ({
  prisma: { client: { findMany: vi.fn(), findUnique: vi.fn() } },
}));

import { generateClientNumbers } from '../lib/clientNumber.js';
import { prisma } from '../lib/prisma.js';

beforeEach(() => {
  vi.mocked(prisma.client.findMany).mockReset();
  vi.mocked(prisma.client.findUnique).mockReset();
});

describe('generateClientNumbers', () => {
  it('요청한 개수만큼, 서로 겹치지 않는 번호를 만든다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    const numbers = await generateClientNumbers('org1', 200);

    expect(numbers).toHaveLength(200);
    expect(new Set(numbers).size).toBe(200);
  });

  it('행 수와 무관하게 DB는 한 번만 읽는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await generateClientNumbers('org1', 200);

    // 회귀 지점: 예전에는 행마다 findUnique로 중복을 확인해 200행이면 왕복이 200회였다.
    expect(vi.mocked(prisma.client.findMany)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.client.findUnique)).not.toHaveBeenCalled();
  });

  it('이미 쓰이고 있는 번호는 다시 내주지 않는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);
    const [taken] = await generateClientNumbers('org1', 1);

    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      { clientNumber: taken },
    ] as never);
    const next = await generateClientNumbers('org1', 50);

    expect(next).not.toContain(taken);
  });

  it('0개를 요청하면 DB를 읽지 않는다', async () => {
    const numbers = await generateClientNumbers('org1', 0);

    expect(numbers).toEqual([]);
    expect(vi.mocked(prisma.client.findMany)).not.toHaveBeenCalled();
  });

  it('기관 범위로만 기존 번호를 읽는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    await generateClientNumbers('org1', 3);

    expect(vi.mocked(prisma.client.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org1' } }),
    );
  });
});
