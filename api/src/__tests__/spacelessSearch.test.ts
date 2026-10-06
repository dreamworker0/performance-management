import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: { $queryRaw: vi.fn() },
}));

import { prisma } from '../lib/prisma.js';
import {
  compactSearchTerm,
  spacelessLikePattern,
  findSpacelessNameMatches,
  findSpacelessPartnerIds,
} from '../lib/spacelessSearch.js';

// 현장 요청(2026-10): "1인가구커뮤니티"로 찾아도 "1인가구 커뮤니티"가 걸려야 한다.
describe('spacelessSearch', () => {
  beforeEach(() => {
    vi.mocked(prisma.$queryRaw).mockReset();
  });

  describe('compactSearchTerm', () => {
    it('공백(띄어쓰기·탭·줄바꿈)을 모두 지운다', () => {
      expect(compactSearchTerm(' 1인가구  커뮤니티\t사업 ')).toBe('1인가구커뮤니티사업');
    });

    it('남는 글자가 없으면 null — 검색하지 않는다', () => {
      expect(compactSearchTerm('   ')).toBeNull();
      expect(compactSearchTerm('')).toBeNull();
      expect(compactSearchTerm(undefined)).toBeNull();
    });
  });

  describe('spacelessLikePattern', () => {
    it('부분 일치 패턴으로 감싼다', () => {
      expect(spacelessLikePattern('김철수')).toBe('%김철수%');
    });

    it('%·_·\\ 는 와일드카드가 아니라 글자로 찾는다', () => {
      expect(spacelessLikePattern('50%_a\\b')).toBe('%50\\%\\_a\\\\b%');
    });
  });

  describe('findSpacelessNameMatches', () => {
    it('갈래별로 id를 나눠 담는다', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([
        { kind: 'client', id: 'c1' },
        { kind: 'client', id: 'c2' },
        { kind: 'partner', id: 'p1' },
        { kind: 'user', id: 'u1' },
        { kind: 'category', id: 'k1' },
      ] as never);

      const m = await findSpacelessNameMatches('org1', '1인가구커뮤니티');

      expect(m).toEqual({ clientIds: ['c1', 'c2'], partnerIds: ['p1'], userIds: ['u1'], categoryIds: ['k1'] });
    });

    it('네 갈래 모두 organizationId로 묶는다(절대 규칙 1)', async () => {
      vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([] as never);

      await findSpacelessNameMatches('org1', '김');

      const [strings, ...values] = vi.mocked(prisma.$queryRaw).mock.calls[0] as [TemplateStringsArray, ...unknown[]];
      const sql = strings.join('?');
      expect(sql.match(/"organizationId" = \?/g)).toHaveLength(4);
      expect(values.filter((v) => v === 'org1')).toHaveLength(4);
      // 공백 정규식이 템플릿 이스케이프로 깨지지 않도록 POSIX 클래스를 쓴다.
      expect(JSON.stringify(values)).toContain('[[:space:]]');
    });
  });

  it('단체 검색도 기관으로 묶고 공백 없는 패턴을 쓴다', async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ id: 'p1' }] as never);

    const ids = await findSpacelessPartnerIds('org1', '행복나눔센터');

    expect(ids).toEqual(['p1']);
    const values = (vi.mocked(prisma.$queryRaw).mock.calls[0] as unknown[]).slice(1);
    expect(values).toContain('org1');
    expect(values).toContain('%행복나눔센터%');
  });
});
