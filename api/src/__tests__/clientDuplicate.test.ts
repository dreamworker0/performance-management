/**
 * 이용자 중복 판정 — 2026-09-06 현장 제보.
 *
 * "이름이 동일해도 저장이 되서 중복인원이 너무 많이 등록되는 상황입니다."
 *
 * 원래 판정은 생년월일과 연락처가 **둘 다** 있고 연락처까지 일치해야만 걸렸다.
 * 복지관 이용자는 연락처가 없는 경우(아동·시설 거주 등)가 흔해서 사실상 거의
 * 걸리지 않았고, 그래서 같은 사람이 계속 새로 등록됐다.
 *
 * 그 중복은 통계에도 번진다 — clientId 가 다르면 실인원 Set 이 두 명으로 센다.
 * (같은 날 올라온 실인원 중복 집계 제보의 두 번째 원인이다.)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/prisma.js', () => ({
  prisma: {
    client: { findMany: vi.fn() },
  },
}));

import { prisma } from '../lib/prisma.js';
import { checkClientDuplicate } from '../services/clientService.js';

const findMany = prisma.client.findMany as unknown as ReturnType<typeof vi.fn>;

/** DB가 돌려주는 모양의 후보 하나. */
function candidate(over: Partial<{ id: string; clientNumber: string; name: string; status: string; birthDate: Date; phone: string | null }> = {}) {
  return {
    id: over.id ?? 'c1',
    clientNumber: over.clientNumber ?? 'A-0001',
    name: over.name ?? '홍길동',
    status: over.status ?? 'active',
    profile: {
      birthDate: over.birthDate ?? new Date('2015-03-02T00:00:00Z'),
      phone: over.phone === undefined ? null : over.phone,
    },
  };
}

beforeEach(() => {
  findMany.mockReset();
});

describe('checkClientDuplicate — 이름 + 생년월일이 기준이다', () => {
  it('연락처가 없어도 이름·생년월일이 같으면 잡는다 (제보된 구멍)', async () => {
    findMany.mockResolvedValue([candidate({ phone: null })]);

    const found = await checkClientDuplicate('org-1', '홍길동', '2015-03-02', null);

    expect(found).toHaveLength(1);
    expect(found[0]!.name).toBe('홍길동');
    // 연락처가 없으니 "연락처도 같음"으로 강조하면 안 된다.
    expect(found[0]!.phoneMatches).toBe(false);
  });

  it('연락처가 서로 달라도 이름·생년월일이 같으면 잡는다', async () => {
    findMany.mockResolvedValue([candidate({ phone: '010-1111-2222' })]);

    const found = await checkClientDuplicate('org-1', '홍길동', '2015-03-02', '010-9999-8888');

    expect(found).toHaveLength(1);
    expect(found[0]!.phoneMatches).toBe(false);
  });

  it('연락처까지 같으면 표시해 준다 — 같은 사람일 가능성이 훨씬 높다', async () => {
    findMany.mockResolvedValue([candidate({ phone: '01011112222' })]);

    // 하이픈 유무는 같은 번호로 본다(normalizePhone).
    const found = await checkClientDuplicate('org-1', '홍길동', '2015-03-02', '010-1111-2222');

    expect(found[0]!.phoneMatches).toBe(true);
  });

  it('생년월일이 없으면 판정하지 않는다 — 이름만으로는 동명이인 위험이 크다', async () => {
    const found = await checkClientDuplicate('org-1', '홍길동', null, '010-1111-2222');

    expect(found).toEqual([]);
    // 조회 자체를 하지 않아야 한다.
    expect(findMany).not.toHaveBeenCalled();
  });

  it('후보가 여럿이면 전부 돌려준다 — 이미 쌓인 중복을 가리지 않는다', async () => {
    findMany.mockResolvedValue([
      candidate({ id: 'c1', clientNumber: 'A-0001' }),
      candidate({ id: 'c2', clientNumber: 'A-0007', status: 'closed' }),
    ]);

    const found = await checkClientDuplicate('org-1', '홍길동', '2015-03-02', null);

    expect(found.map((f) => f.clientNumber)).toEqual(['A-0001', 'A-0007']);
    expect(found[1]!.status).toBe('closed');
  });

  it('겹치는 사람이 없으면 빈 배열', async () => {
    findMany.mockResolvedValue([]);

    expect(await checkClientDuplicate('org-1', '홍길동', '2015-03-02', null)).toEqual([]);
  });

  it('기관 안에서만 찾는다 — 다른 기관 이용자가 섞이면 안 된다 (절대 규칙 1)', async () => {
    findMany.mockResolvedValue([]);

    await checkClientDuplicate('org-1', '홍길동', '2015-03-02', null);

    const where = findMany.mock.calls[0]![0].where;
    expect(where.organizationId).toBe('org-1');
    expect(where.profile.birthDate).toEqual(new Date('2015-03-02'));
    // 이름은 DB에 맡기지 않는다 — `name = '한영숙'`은 조합형으로 저장된 같은 이름을
    // 놓친다. 생년월일로 좁힌 뒤 이름은 아래 describe의 규칙으로 맞춘다.
    expect(where.name).toBeUndefined();
  });

  it('이름 앞뒤 공백은 무시한다', async () => {
    findMany.mockResolvedValue([candidate({ name: '홍길동' })]);

    expect(await checkClientDuplicate('org-1', '  홍길동  ', '2015-03-02', null)).toHaveLength(1);
  });
});

// 중복 정리 화면과 같은 판정을 쓴다. 눈에 같은 이름이 문자열로는 다를 수 있어서다 —
// 한글의 조합형(NFD)/완성형(NFC), 엑셀에서 들어온 이름의 사이 공백·제로폭 문자.
// 여기서 놓치면 중복이 애초에 쌓이는 입구가 열린 채로 남는다.
describe('checkClientDuplicate — 눈에 같은 이름을 같게 본다', () => {
  it('이미 있는 이름이 조합형(NFD)으로 저장돼 있어도 잡는다', async () => {
    findMany.mockResolvedValue([candidate({ name: '한영숙'.normalize('NFD') })]);

    const found = await checkClientDuplicate('org-1', '한영숙'.normalize('NFC'), '2015-03-02', null);

    expect(found).toHaveLength(1);
  });

  it('이름 사이에 공백이나 제로폭 문자가 섞여 있어도 잡는다', async () => {
    findMany.mockResolvedValue([
      candidate({ id: 'c1', name: '한 영숙' }),
      candidate({ id: 'c2', name: '한영숙​' }),
    ]);

    const found = await checkClientDuplicate('org-1', '한영숙', '2015-03-02', null);

    expect(found.map((f) => f.id)).toEqual(['c1', 'c2']);
  });

  it('생년월일이 같아도 이름이 다르면 잡지 않는다', async () => {
    findMany.mockResolvedValue([
      candidate({ id: 'c1', name: '한영숙' }),
      candidate({ id: 'c2', name: '한영철' }),
    ]);

    const found = await checkClientDuplicate('org-1', '한영숙', '2015-03-02', null);

    expect(found.map((f) => f.id)).toEqual(['c1']);
  });

  it('돌려주는 이름은 저장된 원본 그대로다', async () => {
    findMany.mockResolvedValue([candidate({ name: '한 영숙' })]);

    const found = await checkClientDuplicate('org-1', '한영숙', '2015-03-02', null);

    expect(found[0]!.name).toBe('한 영숙');
  });
});
