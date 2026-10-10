import { describe, it, expect } from 'vitest';
import {
  splitEnrollmentLine,
  matchEnrollmentLines,
} from '../../hooks/utils/enrollmentBulkParse';
import type { ClientListItem } from '../../types/client';

function client(id: string, name: string, clientNumber: string, birthDate: string | null): ClientListItem {
  return {
    id,
    clientNumber,
    name,
    status: 'active',
    closedAt: null,
    createdAt: '',
    profile: { gender: null, birthDate, phone: null },
  } as ClientListItem;
}

// 같은 이름이 둘 — 이름만으로는 누구인지 가릴 수 없는 상황을 픽스처에 넣는다.
const CLIENTS = [
  client('c-1', '권민지', 'GYWD-78BR', '1986-12-15'),
  client('c-2', '권민지', 'Q4D6-YK6V', '1990-11-11'),
  client('c-3', '김유빈', 'KRM9-U74S', '2001-05-02'),
  client('c-4', '나재현', 'DDSQ-FBGG', null),
];

describe('splitEnrollmentLine', () => {
  it('이름만 적어도 된다', () => {
    expect(splitEnrollmentLine('권민지')).toEqual({ name: '권민지', clientNumber: '', birthDate: '', birthYear: '' });
  });

  it('탭으로 나눈 이름·이용자번호를 가른다', () => {
    expect(splitEnrollmentLine('김유빈\tKRM9-U74S')).toEqual({
      name: '김유빈', clientNumber: 'KRM9-U74S', birthDate: '', birthYear: '',
    });
  });

  it('쉼표도 받는다', () => {
    expect(splitEnrollmentLine('김유빈, KRM9-U74S')).toEqual({
      name: '김유빈', clientNumber: 'KRM9-U74S', birthDate: '', birthYear: '',
    });
  });

  it('한글 입력기의 전각 쉼표(，)와 쉼표 앞뒤 공백도 칸 나눔으로 받는다', () => {
    expect(splitEnrollmentLine('김유빈 ， KRM9-U74S')).toMatchObject({ name: '김유빈', clientNumber: 'KRM9-U74S' });
  });

  it('출생연도 네 자리만 적어도 받는다 — 생년월일을 다 외우지 못한다', () => {
    expect(splitEnrollmentLine('권민지, 1986')).toEqual({
      name: '권민지', clientNumber: '', birthDate: '', birthYear: '1986',
    });
  });

  it('날짜로 읽히는 칸은 위치와 무관하게 생년월일로 본다', () => {
    // 이름 + 생년월일 두 칸만 붙여넣는 경우가 잦다.
    expect(splitEnrollmentLine('권민지\t1986-12-15')).toEqual({
      name: '권민지', clientNumber: '', birthDate: '1986-12-15', birthYear: '',
    });
    expect(splitEnrollmentLine('권민지\t1986.12.15')).toEqual({
      name: '권민지', clientNumber: '', birthDate: '1986-12-15', birthYear: '',
    });
  });
});

describe('matchEnrollmentLines', () => {
  const none = new Set<string>();

  it('이름이 하나뿐이면 그 사람으로 맞춘다', () => {
    const rows = matchEnrollmentLines('김유빈', CLIENTS, none);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'ok' });
    expect(rows[0]!.client!.id).toBe('c-3');
  });

  it('동명이인은 이용자번호로 가린다', () => {
    const rows = matchEnrollmentLines('권민지\tQ4D6-YK6V', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'ok' });
    expect(rows[0]!.client!.id).toBe('c-2');
  });

  it('동명이인은 생년월일로도 가린다', () => {
    const rows = matchEnrollmentLines('권민지\t1986-12-15', CLIENTS, none);
    expect(rows[0]!.client!.id).toBe('c-1');
  });

  it('이름만 적은 동명이인은 오류로 남긴다 — 모른 채 올리지 않는다', () => {
    const rows = matchEnrollmentLines('권민지', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'ambiguous', matchCount: 2 });
    expect(rows[0]!.client).toBeUndefined();
  });

  it('동명이인은 출생연도만으로도 가린다', () => {
    const rows = matchEnrollmentLines('권민지, 1986', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'ok' });
    expect(rows[0]!.client!.id).toBe('c-1');
  });

  it('이용자번호가 틀렸어도 이름이 있으면 이름으로 다시 찾는다', () => {
    // "찾을 수 없음"으로 끝내면 같은 이름이 명부에 있어도 손으로 다시 찾아야 한다.
    const one = matchEnrollmentLines('김유빈, ZZZZ-9999', CLIENTS, none);
    expect(one[0]).toMatchObject({ status: 'ok' });
    expect(one[0]!.client!.id).toBe('c-3');

    const twins = matchEnrollmentLines('권민지, ZZZZ-9999', CLIENTS, none);
    expect(twins[0]).toMatchObject({ status: 'ambiguous', matchCount: 2 });
  });

  it('동명이인 줄에는 고를 수 있게 후보를 함께 담는다', () => {
    const rows = matchEnrollmentLines('권민지', CLIENTS, none);
    expect(rows[0]!.candidates?.map((c) => c.id)).toEqual(['c-1', 'c-2']);
  });

  it('생년월일로 좁혀도 여럿이면 좁힌 후보만 담는다', () => {
    const twins = [...CLIENTS, client('c-5', '권민지', 'ZZZZ-0001', '1986-12-15')];
    const rows = matchEnrollmentLines('권민지\t1986-12-15', twins, none);
    expect(rows[0]).toMatchObject({ status: 'ambiguous', matchCount: 2 });
    expect(rows[0]!.candidates?.map((c) => c.id)).toEqual(['c-1', 'c-5']);
  });

  // 생년월일을 잘못 적었거나 명부 값이 하루 밀려 있으면(7/24 이전 엑셀 업로드) 아무도 안 걸린다.
  // "찾을 수 없음"으로 끝내지 않고 후보를 남긴다 — 같은 해에 태어난 사람이 있으면 그들로 좁힌다.
  it('동명이인 중 생년월일이 맞는 사람이 없으면 같은 해 후보를 담아 고르게 한다', () => {
    const rows = matchEnrollmentLines('권민지, 1986-12-16', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'ambiguous', birthMismatch: true, matchCount: 1 });
    expect(rows[0]!.candidates?.map((c) => c.id)).toEqual(['c-1']);
  });

  it('같은 해 후보도 없으면 이름이 같은 사람 전부를 담는다', () => {
    const rows = matchEnrollmentLines('권민지, 1970-01-01', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'ambiguous', birthMismatch: true, matchCount: 2 });
    expect(rows[0]!.candidates?.map((c) => c.id)).toEqual(['c-1', 'c-2']);
  });

  it('명부에 없는 이름은 찾을 수 없다고 남긴다', () => {
    const rows = matchEnrollmentLines('홍길동', CLIENTS, none);
    expect(rows[0]).toMatchObject({ status: 'notFound' });
  });

  it('이미 명단에 있으면 등록 대상에서 뺀다', () => {
    const rows = matchEnrollmentLines('김유빈', CLIENTS, new Set(['c-3']));
    expect(rows[0]).toMatchObject({ status: 'enrolled' });
  });

  it('같은 사람을 두 줄에 적으면 둘째 줄은 중복으로 본다', () => {
    const rows = matchEnrollmentLines('김유빈\n김유빈', CLIENTS, none);
    expect(rows.map((r) => r.status)).toEqual(['ok', 'enrolled']);
  });

  it('빈 줄은 건너뛰고 줄 번호는 원래 위치를 가리킨다', () => {
    const rows = matchEnrollmentLines('김유빈\n\n나재현', CLIENTS, none);
    expect(rows.map((r) => r.lineNo)).toEqual([1, 3]);
  });

  it('여러 줄을 섞어 넣으면 줄마다 따로 판정한다', () => {
    const rows = matchEnrollmentLines(
      ['김유빈', '권민지', '홍길동', '나재현\tDDSQ-FBGG'].join('\n'),
      CLIENTS,
      none,
    );
    expect(rows.map((r) => r.status)).toEqual(['ok', 'ambiguous', 'notFound', 'ok']);
  });
});
