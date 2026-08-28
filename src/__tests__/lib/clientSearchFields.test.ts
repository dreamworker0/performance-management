import { describe, it, expect } from 'vitest';
import {
  normalizeClientSearchFields,
  formatClientSearchHint,
  DEFAULT_CLIENT_SEARCH_FIELDS,
  CLIENT_SEARCH_FIELD_MAX,
  type ClientSearchField,
} from '../../lib/clientSearchFields';

const 홍길동 = {
  profile: {
    gender: 'male' as const,
    birthDate: '1971-03-09',
    phone: '010-1234-5678',
    adminDistrict: { name: '방화2동' },
  },
};

describe('normalizeClientSearchFields', () => {
  it('미설정이면 기존 화면과 같은 기본 조합을 쓴다', () => {
    expect(normalizeClientSearchFields(null)).toEqual(DEFAULT_CLIENT_SEARCH_FIELDS);
    expect(normalizeClientSearchFields(undefined)).toEqual(DEFAULT_CLIENT_SEARCH_FIELDS);
  });

  it('빈 배열은 "아무것도 안 보여줌"으로 그대로 둔다', () => {
    expect(normalizeClientSearchFields([])).toEqual([]);
  });

  it('고른 순서와 무관하게 표시 순서로 정렬한다', () => {
    expect(normalizeClientSearchFields(['phone', 'gender'])).toEqual(['gender', 'phone']);
  });

  it('모르는 키와 중복은 버린다', () => {
    expect(normalizeClientSearchFields(['gender', 'gender', 'nickname'])).toEqual(['gender']);
  });

  it('상한을 넘는 값이 저장돼 있어도 상한까지만 쓴다', () => {
    const all: ClientSearchField[] = ['gender', 'age', 'birthDate', 'phone', 'district'];
    expect(normalizeClientSearchFields(all)).toHaveLength(CLIENT_SEARCH_FIELD_MAX);
  });

  it('배열이 아닌 값은 기본 조합으로 되돌린다', () => {
    expect(normalizeClientSearchFields('gender')).toEqual(DEFAULT_CLIENT_SEARCH_FIELDS);
  });
});

describe('formatClientSearchHint', () => {
  it('고른 항목만 정해진 순서로 잇는다', () => {
    expect(formatClientSearchHint(홍길동, ['phone', 'gender'])).toBe('남 · 010-1234-5678');
  });

  it('나이는 생년월일에서 계산한다', () => {
    const hint = formatClientSearchHint(홍길동, ['age']);
    expect(hint).toMatch(/^만 \d+세$/);
  });

  it('행정동·생년월일도 그대로 보여준다', () => {
    expect(formatClientSearchHint(홍길동, ['birthDate', 'district'])).toBe('1971-03-09 · 방화2동');
  });

  it('값이 비어 있는 항목은 건너뛴다', () => {
    const 프로필없음 = { profile: null };
    expect(formatClientSearchHint(프로필없음, ['gender', 'phone'])).toBe('');

    const 전화없음 = { profile: { gender: 'female' as const, birthDate: null, phone: null } };
    expect(formatClientSearchHint(전화없음, ['gender', 'phone'])).toBe('여');
  });
});
