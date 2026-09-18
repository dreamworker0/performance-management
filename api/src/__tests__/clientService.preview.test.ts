import { describe, it, expect, vi, beforeEach } from 'vitest';

// previewBulkClients는 prisma.client.findMany로 기존 이용자를 읽어 행별 매칭을 판정한다.
// 매칭 인덱스 구성은 실제 로직(clientMatch)을 쓰고, DB와 외부 의존성만 mock한다.
vi.mock('../lib/prisma.js', () => ({
  prisma: { client: { findMany: vi.fn() } },
}));
vi.mock('../lib/kakaoAddress.js', () => ({
  resolveAddressToAdminDong: vi.fn(),
  KakaoApiAuthError: class extends Error {},
  KakaoApiKeyMissingError: class extends Error {},
}));
vi.mock('../lib/clientNumber.js', () => ({ generateClientNumber: vi.fn() }));

import { previewBulkClients } from '../services/clientService.js';
import { prisma } from '../lib/prisma.js';

const existing = [
  {
    id: 'cli-1',
    clientNumber: 'A001',
    name: '홍길동',
    status: 'active',
    profile: { birthDate: new Date('1950-03-15'), phone: '010-1111-2222' },
  },
];

beforeEach(() => {
  vi.mocked(prisma.client.findMany).mockReset();
});

describe('previewBulkClients — 고유번호(clientId) 우선 매칭', () => {
  it('clientId가 일치하면 이름·생년월일·연락처가 모두 달라도 kind=id로 매칭', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce(existing as never);

    const res = await previewBulkClients('org1', [
      { name: '홍길동(개명)', clientId: 'cli-1', birthDate: '1999-01-01', phone: '010-9999-9999' },
    ]);

    const row = res.rows[0]!;
    expect(row.dbMatch?.kind).toBe('id');
    expect(row.dbMatch?.clientId).toBe('cli-1');
  });

  it('존재하지 않는 clientId면 ID 매칭은 무시하고 이름+생년월일+연락처로 폴백', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce(existing as never);

    const res = await previewBulkClients('org1', [
      { name: '홍길동', clientId: 'ghost-id', birthDate: '1950-03-15', phone: '010-1111-2222' },
    ]);

    // 고유번호는 못 찾았지만 이름·생년월일·연락처가 같아 완전 일치로 잡힌다.
    expect(res.rows[0]!.dbMatch?.kind).toBe('exact');
  });

  it('clientId가 없으면 기존 매칭 로직(exact)만 적용', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce(existing as never);

    const res = await previewBulkClients('org1', [
      { name: '홍길동', birthDate: '1950-03-15', phone: '010-1111-2222' },
    ]);

    expect(res.rows[0]!.dbMatch?.kind).toBe('exact');
  });

  it('다른 기관의 clientId는 existing에 없으므로 ID 매칭되지 않는다 (조직 격리)', async () => {
    // findMany는 organizationId로 이미 좁혀 조회하므로, 타 기관 id는 목록에 없다.
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce(existing as never);

    const res = await previewBulkClients('org1', [
      { name: '아무개', clientId: 'other-org-client', birthDate: '2000-01-01', phone: '010-0000-0000' },
    ]);

    expect(res.rows[0]!.dbMatch).toBeUndefined();
  });
});

// 중복 정리·신규 등록 경고와 같은 판정을 쓴다. 엑셀에서 들어온 이름에는 조합형(NFD)
// 한글이나 사이 공백·제로폭 문자가 섞이고, 그대로 비교하면 같은 사람이 새 이용자로
// 들어간다 — 중복이 쌓이는 입구가 여기다.
describe('previewBulkClients — 눈에 같은 이름을 같게 본다', () => {
  it('엑셀 이름이 조합형(NFD)이어도 기존 이용자로 잡는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      {
        id: 'cli-9',
        clientNumber: 'A009',
        name: '한영숙'.normalize('NFC'),
        status: 'active',
        profile: { birthDate: new Date('1960-02-15'), phone: '010-1111-2222' },
      },
    ] as never);

    const res = await previewBulkClients('org1', [
      { name: '한영숙'.normalize('NFD'), birthDate: '1960-02-15', phone: '010-1111-2222' },
    ]);

    expect(res.rows[0]!.dbMatch?.kind).toBe('exact');
    expect(res.rows[0]!.dbMatch?.clientId).toBe('cli-9');
  });

  it('이름 사이 공백만 다르면 연락처가 달라도 이름·생년월일로 잡는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      {
        id: 'cli-9',
        clientNumber: 'A009',
        name: '한 영숙',
        status: 'active',
        profile: { birthDate: new Date('1960-02-15'), phone: '010-1111-2222' },
      },
    ] as never);

    const res = await previewBulkClients('org1', [
      { name: '한영숙', birthDate: '1960-02-15', phone: '010-3333-4444' },
    ]);

    expect(res.rows[0]!.dbMatch?.kind).toBe('similar');
    expect(res.rows[0]!.dbMatch?.clientId).toBe('cli-9');
  });

  it('엑셀 안에서도 표기만 다른 같은 사람은 한 묶음으로 본다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([] as never);

    const res = await previewBulkClients('org1', [
      { name: '한영숙', birthDate: '1960-02-15', phone: '010-1111-2222' },
      { name: '한영숙'.normalize('NFD'), birthDate: '1960-02-15', phone: '010-1111-2222' },
    ]);

    const [a, b] = res.rows;
    expect(a!.intraDuplicateGroupId).toBeDefined();
    expect(b!.intraDuplicateGroupId).toBe(a!.intraDuplicateGroupId);
  });

  it('이름이 정말 다르면 묶지 않는다', async () => {
    vi.mocked(prisma.client.findMany).mockResolvedValueOnce([
      {
        id: 'cli-9',
        clientNumber: 'A009',
        name: '한영철',
        status: 'active',
        profile: { birthDate: new Date('1960-02-15'), phone: '010-1111-2222' },
      },
    ] as never);

    const res = await previewBulkClients('org1', [
      { name: '한영숙', birthDate: '1960-02-15', phone: '010-1111-2222' },
    ]);

    expect(res.rows[0]!.dbMatch).toBeUndefined();
  });
});
