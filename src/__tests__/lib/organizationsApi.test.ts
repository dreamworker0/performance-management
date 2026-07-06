import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockApiFetch = vi.fn();
vi.mock('../../lib/api/client', () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}));

import { getOrgMemberCountMap } from '../../lib/api/organizations';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('getOrgMemberCountMap — 기관별 멤버 수 (PG User 정본)', () => {
  it('GET /organizations의 _count.users를 기관 id → 수 맵으로 변환한다', async () => {
    mockApiFetch.mockResolvedValue([
      { id: 'org1', name: 'A', code: 'A1', createdAt: '', _count: { users: 12 } },
      { id: 'org2', name: 'B', code: 'B1', createdAt: '', _count: { users: 0 } },
      { id: 'org3', name: 'C', code: 'C1', createdAt: '' }, // _count 누락 케이스
    ]);

    const map = await getOrgMemberCountMap();

    expect(mockApiFetch).toHaveBeenCalledWith('/organizations');
    expect(map).toEqual({ org1: 12, org2: 0, org3: 0 });
  });
});
