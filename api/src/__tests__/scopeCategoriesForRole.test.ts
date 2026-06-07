import { describe, it, expect, vi, beforeEach } from 'vitest';

// prisma 모듈 모킹 — 실제 DB 연결 없이 순수 로직만 검증.
// firebase-admin도 auth.ts가 import하므로 함께 stub.
// vi.mock은 hoist되므로 factory 안에서 mock 변수를 직접 만든다.
vi.mock('../lib/prisma.js', () => ({
  prisma: { category: { findMany: vi.fn() } },
}));
vi.mock('../lib/firebaseAdmin.js', () => ({ auth: {} }));

import { scopeCategoriesForRole } from '../middleware/auth.js';
import { prisma } from '../lib/prisma.js';

const mockFindMany = vi.mocked(prisma.category.findMany);

describe('scopeCategoriesForRole', () => {
  beforeEach(() => {
    mockFindMany.mockReset();
  });

  describe('관리 역할 — 무제한', () => {
    it('superAdmin은 빈 스코프({})를 반환 — 기관 전체 접근', async () => {
      const scope = await scopeCategoriesForRole('org1', 'superAdmin', 'me');
      expect(scope).toEqual({});
      expect(mockFindMany).not.toHaveBeenCalled();
    });

    it('admin은 빈 스코프', async () => {
      const scope = await scopeCategoriesForRole('org1', 'admin', 'me');
      expect(scope).toEqual({});
    });

    it('employee는 빈 스코프 — instructor/teamLeader만 스코프가 좁혀짐', async () => {
      const scope = await scopeCategoriesForRole('org1', 'employee', 'me');
      expect(scope).toEqual({});
    });
  });

  describe('instructor 스코프 격리', () => {
    it('담당 leaf의 id + 조상 id 집합을 반환한다', async () => {
      // 첫 호출: 담당 leaf 조회 결과
      mockFindMany.mockResolvedValueOnce([
        { id: 'leaf-A', path: '/2026/관/항/세부/세목-A', fiscalYear: 2026 },
        { id: 'leaf-B', path: '/2026/관/항/세부/세목-B', fiscalYear: 2026 },
      ] as never);
      // 두 번째 호출: 조상 조회 결과
      mockFindMany.mockResolvedValueOnce([
        { id: 'anc-1' },
        { id: 'anc-2' },
        { id: 'anc-3' },
      ] as never);

      const scope = await scopeCategoriesForRole('org1', 'instructor', 'inst-uid');

      expect(scope).toEqual({
        id: { in: ['leaf-A', 'leaf-B', 'anc-1', 'anc-2', 'anc-3'] },
      });
    });

    it('첫 호출에 organizationId + isLeaf + (assignedUserIds.has(uid) OR 담당자미지정) 조건이 들어간다', async () => {
      mockFindMany.mockResolvedValueOnce([] as never);

      await scopeCategoriesForRole('org-x', 'instructor', 'inst-uid');

      expect(mockFindMany).toHaveBeenCalledWith({
        where: {
          organizationId: 'org-x',
          isLeaf: true,
          OR: [
            { assignedUserIds: { has: 'inst-uid' } },
            { instructorUserIds: { has: 'inst-uid' } },
            // 담당자/팀/강사 모두 미지정 = 전원 허용
            {
              AND: [
                { assignedUserIds: { isEmpty: true } },
                { assignedTeamIds: { isEmpty: true } },
                { instructorUserIds: { isEmpty: true } },
              ],
            },
          ],
        },
        select: { id: true, path: true, fiscalYear: true },
      });
    });


    it('fiscalYear 인자가 있으면 leaf 조건에 fiscalYear 포함', async () => {
      mockFindMany.mockResolvedValueOnce([] as never);

      await scopeCategoriesForRole('org1', 'instructor', 'me', 2025);

      const arg = mockFindMany.mock.calls[0]?.[0] as { where: { fiscalYear: number } };
      expect(arg.where.fiscalYear).toBe(2025);
    });

    it('담당 leaf가 0개면 id 배열도 비어있다 — 어떤 카테고리도 보지 못함', async () => {
      mockFindMany.mockResolvedValueOnce([] as never);

      const scope = await scopeCategoriesForRole('org1', 'instructor', 'inst-uid');

      expect(scope).toEqual({ id: { in: [] } });
      // 조상 조회는 일어나지 않음(빈 path set)
      expect(mockFindMany).toHaveBeenCalledTimes(1);
    });

    it('회계연도가 섞이면 연도별로 조상 조회를 분리한다', async () => {
      mockFindMany.mockResolvedValueOnce([
        { id: 'l-25', path: '/2025/관/항', fiscalYear: 2025 },
        { id: 'l-26', path: '/2026/관/항', fiscalYear: 2026 },
      ] as never);
      mockFindMany.mockResolvedValue([{ id: 'anc' }] as never);

      await scopeCategoriesForRole('org1', 'instructor', 'me');

      // 첫 호출(leaves) + 연도별 조상 호출 2회 = 총 3회
      expect(mockFindMany).toHaveBeenCalledTimes(3);
    });
  });

  describe('teamLeader 스코프 격리 — instructor와 동일 필터 공유', () => {
    it('teamId가 주어지면 OR 조건에 팀 담당(assignedTeamIds.has)이 포함된다', async () => {
      mockFindMany.mockResolvedValueOnce([] as never);

      await scopeCategoriesForRole('org-x', 'teamLeader', 'tl-uid', undefined, 'team-1');

      expect(mockFindMany).toHaveBeenCalledWith({
        where: {
          organizationId: 'org-x',
          isLeaf: true,
          OR: [
            { assignedUserIds: { has: 'tl-uid' } },
            { instructorUserIds: { has: 'tl-uid' } },
            {
              AND: [
                { assignedUserIds: { isEmpty: true } },
                { assignedTeamIds: { isEmpty: true } },
                { instructorUserIds: { isEmpty: true } },
              ],
            },
            { assignedTeamIds: { has: 'team-1' } },
          ],
        },
        select: { id: true, path: true, fiscalYear: true },
      });
    });

    it('팀 담당 leaf의 id + 조상 id 집합을 반환한다', async () => {
      mockFindMany.mockResolvedValueOnce([
        { id: 'leaf-A', path: '/2026/관/항/세부/세목-A', fiscalYear: 2026 },
      ] as never);
      mockFindMany.mockResolvedValueOnce([{ id: 'anc-1' }] as never);

      const scope = await scopeCategoriesForRole('org1', 'teamLeader', 'tl-uid', undefined, 'team-1');

      expect(scope).toEqual({ id: { in: ['leaf-A', 'anc-1'] } });
    });

    it('팀 미배정(teamId=null) 팀장은 팀 조건 없이 개인 담당/미지정만 본다', async () => {
      mockFindMany.mockResolvedValueOnce([] as never);

      await scopeCategoriesForRole('org1', 'teamLeader', 'tl-uid');

      const arg = mockFindMany.mock.calls[0]?.[0] as { where: { OR: unknown[] } };
      // 팀 조건이 추가되지 않으므로 OR 길이는 3 (개인/강사/미지정)
      expect(arg.where.OR).toHaveLength(3);
    });
  });
});
