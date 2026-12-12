// 연락처 검색 표식(lib/phoneSearchIndex.ts) 단위 테스트
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { computePhoneSearchHashes, phoneSearchCondition } from '../lib/phoneSearchIndex.js';

const KEY_A = randomBytes(32).toString('base64');
const KEY_B = randomBytes(32).toString('base64');
const ORIGINAL = { key: process.env.PII_ENCRYPTION_KEY, old: process.env.PII_ENCRYPTION_KEY_OLD };

describe('phoneSearchIndex', () => {
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = KEY_A;
    delete process.env.PII_ENCRYPTION_KEY_OLD;
  });
  afterEach(() => {
    if (ORIGINAL.key === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = ORIGINAL.key;
    if (ORIGINAL.old === undefined) delete process.env.PII_ENCRYPTION_KEY_OLD;
    else process.env.PII_ENCRYPTION_KEY_OLD = ORIGINAL.old;
  });

  it('저장한 번호의 표식과 검색어의 표식이 맞는다 — 뒷자리·전체 번호', () => {
    const stored = computePhoneSearchHashes('010-1234-5678');
    expect(phoneSearchCondition('5678')).toEqual({ phoneLast4Hash: { in: [stored.phoneLast4Hash] } });
    expect(phoneSearchCondition('010 1234 5678')).toEqual({ phoneHash: { in: [stored.phoneHash] } });
    expect(phoneSearchCondition('01012345678')).toEqual({ phoneHash: { in: [stored.phoneHash] } });
  });

  it('서울 번호(9자리)도 전체 번호로 찾는다', () => {
    const stored = computePhoneSearchHashes('02-123-4567');
    expect(phoneSearchCondition('021234567')).toEqual({ phoneHash: { in: [stored.phoneHash] } });
  });

  it('번호가 아닌 검색어·애매한 길이는 연락처로 찾지 않는다', () => {
    expect(phoneSearchCondition('홍길동')).toBeNull();
    expect(phoneSearchCondition('C-2026-0001')).toBeNull();
    expect(phoneSearchCondition('123')).toBeNull();
    expect(phoneSearchCondition('123456')).toBeNull();
    expect(phoneSearchCondition('')).toBeNull();
    expect(phoneSearchCondition(undefined)).toBeNull();
  });

  it('번호가 없거나 숫자가 4개 미만이면 표식이 없다', () => {
    expect(computePhoneSearchHashes(null)).toEqual({ phoneHash: null, phoneLast4Hash: null });
    expect(computePhoneSearchHashes('')).toEqual({ phoneHash: null, phoneLast4Hash: null });
    expect(computePhoneSearchHashes('12')).toEqual({ phoneHash: null, phoneLast4Hash: null });
  });

  it('키가 다르면 표식도 다르다 — 키 없이는 번호를 맞춰 볼 수 없다', () => {
    const a = computePhoneSearchHashes('010-1234-5678');
    process.env.PII_ENCRYPTION_KEY = KEY_B;
    const b = computePhoneSearchHashes('010-1234-5678');
    expect(a.phoneHash).not.toBe(b.phoneHash);
  });

  it('키 회전 중에는 구키 표식도 함께 찾는다', () => {
    const before = computePhoneSearchHashes('010-1234-5678'); // 구키(A)로 저장된 행
    process.env.PII_ENCRYPTION_KEY = KEY_B;
    process.env.PII_ENCRYPTION_KEY_OLD = KEY_A;
    const cond = phoneSearchCondition('5678') as { phoneLast4Hash: { in: string[] } };
    expect(cond.phoneLast4Hash.in).toHaveLength(2);
    expect(cond.phoneLast4Hash.in).toContain(before.phoneLast4Hash);
  });
});
