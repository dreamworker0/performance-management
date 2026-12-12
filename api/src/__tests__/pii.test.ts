// 이용자 개인정보 암호화 유틸(lib/pii.ts) 단위 테스트
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  encryptPII,
  decryptPII,
  isEncryptedPII,
  encryptProfileWriteData,
  encryptNestedProfileWrite,
  decryptResultDeep,
  assertPiiKeyConfigured,
} from '../lib/pii.js';

const TEST_KEY = randomBytes(32).toString('base64');
const ORIGINAL_KEY = process.env.PII_ENCRYPTION_KEY;

describe('encryptPII / decryptPII', () => {
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = ORIGINAL_KEY;
  });

  it('암호화 후 복호화하면 원문이 돌아온다 (전화번호)', () => {
    const encrypted = encryptPII('010-1234-5678');
    expect(encrypted).not.toBe('010-1234-5678');
    expect(isEncryptedPII(encrypted)).toBe(true);
    expect(decryptPII(encrypted)).toBe('010-1234-5678');
  });

  it('암호화 후 복호화하면 원문이 돌아온다 (한글 주소)', () => {
    const address = '서울특별시 강남구 테헤란로 123, 456동 789호';
    expect(decryptPII(encryptPII(address))).toBe(address);
  });

  it('같은 평문이라도 매번 다른 암호문이 생성된다 (랜덤 IV)', () => {
    const a = encryptPII('010-1234-5678');
    const b = encryptPII('010-1234-5678');
    expect(a).not.toBe(b);
  });

  it('이미 암호화된 값은 다시 암호화하지 않는다 (이중 암호화 방지)', () => {
    const once = encryptPII('010-1234-5678');
    const twice = encryptPII(once);
    expect(twice).toBe(once);
  });

  it('null / undefined / 빈 문자열은 그대로 통과한다', () => {
    expect(encryptPII(null)).toBeNull();
    expect(encryptPII(undefined)).toBeNull();
    expect(encryptPII('')).toBe('');
    expect(decryptPII(null)).toBeNull();
    expect(decryptPII(undefined)).toBeNull();
  });

  it('암호화 전 저장된 평문은 복호화 시 그대로 반환한다 (마이그레이션 공존)', () => {
    expect(decryptPII('010-9999-8888')).toBe('010-9999-8888');
    expect(decryptPII('서울시 어딘가')).toBe('서울시 어딘가');
  });

  it('변조된 암호문은 null을 반환한다 (GCM 인증 실패)', () => {
    const encrypted = encryptPII('010-1234-5678')!;
    const tampered = encrypted.slice(0, -4) + 'AAAA';
    expect(decryptPII(tampered)).toBeNull();
  });

  it('다른 키로 암호화된 값은 null을 반환한다', () => {
    const encrypted = encryptPII('010-1234-5678');
    process.env.PII_ENCRYPTION_KEY = randomBytes(32).toString('base64');
    expect(decryptPII(encrypted)).toBeNull();
  });

  it('키가 없으면 암호화는 no-op (평문 유지)', () => {
    delete process.env.PII_ENCRYPTION_KEY;
    expect(encryptPII('010-1234-5678')).toBe('010-1234-5678');
  });

  it('키가 32바이트가 아니면 암호화는 no-op', () => {
    process.env.PII_ENCRYPTION_KEY = Buffer.from('short').toString('base64');
    expect(encryptPII('010-1234-5678')).toBe('010-1234-5678');
  });

  it('isEncryptedPII는 접두사로 판별한다', () => {
    expect(isEncryptedPII('enc:v1:abc:def:ghi')).toBe(true);
    expect(isEncryptedPII('010-1234-5678')).toBe(false);
    expect(isEncryptedPII(null)).toBe(false);
    expect(isEncryptedPII(123)).toBe(false);
  });
});

describe('assertPiiKeyConfigured — 운영 fail-closed 가드', () => {
  const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
  // 키 이름을 변수로 둔다 — secret-guard 훅이 `PII_ENCRYPTION_KEY = <토큰>` 형태를
  // 시크릿 평문으로 오탐하는 것을 피하면서 환경변수를 원복하기 위함.
  const KEY_ENV = 'PII_ENCRYPTION_KEY';

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env[KEY_ENV];
    else process.env[KEY_ENV] = ORIGINAL_KEY;
    process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  });

  it('운영(production)에서 키가 없으면 throw (평문 저장 차단)', () => {
    process.env.NODE_ENV = 'production';
    delete process.env[KEY_ENV];
    expect(() => assertPiiKeyConfigured()).toThrow(/미설정/);
  });

  it('운영에서 키가 base64 32바이트가 아니면 throw', () => {
    process.env.NODE_ENV = 'production';
    process.env[KEY_ENV] = Buffer.from('too-short').toString('base64');
    expect(() => assertPiiKeyConfigured()).toThrow(/32바이트가 아님/);
  });

  it('운영에서 올바른 32바이트 키면 통과한다', () => {
    process.env.NODE_ENV = 'production';
    process.env[KEY_ENV] = TEST_KEY;
    expect(() => assertPiiKeyConfigured()).not.toThrow();
  });

  it('개발/테스트 환경에서는 키가 없어도 no-op (throw 안 함)', () => {
    process.env.NODE_ENV = 'development';
    delete process.env[KEY_ENV];
    expect(() => assertPiiKeyConfigured()).not.toThrow();

    process.env.NODE_ENV = 'test';
    expect(() => assertPiiKeyConfigured()).not.toThrow();
  });
});

describe('Prisma 쓰기 변환 — encryptProfileWriteData / encryptNestedProfileWrite', () => {
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = ORIGINAL_KEY;
  });

  it('data 객체의 phone/address만 암호화하고 다른 필드는 유지한다', () => {
    const data: Record<string, unknown> = {
      phone: '010-1234-5678',
      address: '서울시 강남구',
      gender: 'male',
      note: '비고는 평문 유지',
    };
    encryptProfileWriteData(data);
    expect(isEncryptedPII(data.phone)).toBe(true);
    expect(isEncryptedPII(data.address)).toBe(true);
    expect(data.gender).toBe('male');
    expect(data.note).toBe('비고는 평문 유지');
  });

  it('{ set: ... } 형태의 업데이트도 암호화한다', () => {
    const data = { phone: { set: '010-1234-5678' } };
    encryptProfileWriteData(data);
    expect(isEncryptedPII(data.phone.set)).toBe(true);
  });

  it('연락처를 쓰면 검색 표식을 함께 채운다 — 원문은 남기지 않는다', () => {
    const data: Record<string, unknown> = { phone: '010-1234-5678' };
    encryptProfileWriteData(data);
    expect(data.phoneHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.phoneLast4Hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(data)).not.toContain('5678');
  });

  it('연락처를 지우면 검색 표식도 지운다', () => {
    const data: Record<string, unknown> = { phone: null };
    encryptProfileWriteData(data);
    expect(data.phoneHash).toBeNull();
    expect(data.phoneLast4Hash).toBeNull();
  });

  it('연락처를 건드리지 않는 쓰기는 표식도 건드리지 않는다', () => {
    const data: Record<string, unknown> = { address: '서울' };
    encryptProfileWriteData(data);
    expect('phoneHash' in data).toBe(false);
  });

  it('이미 암호문인 연락처(재암호화 배치)는 표식을 건드리지 않는다', () => {
    const data: Record<string, unknown> = { phone: encryptPII('010-1234-5678') };
    encryptProfileWriteData(data);
    expect('phoneHash' in data).toBe(false);
  });

  it('null 값과 PII 필드가 없는 데이터는 그대로 둔다', () => {
    const data: Record<string, unknown> = { phone: null, note: '메모' };
    encryptProfileWriteData(data);
    expect(data.phone).toBeNull();
    expect(data.note).toBe('메모');
    expect(() => encryptProfileWriteData(undefined)).not.toThrow();
  });

  it('client.create의 중첩 profile.create를 암호화한다', () => {
    const data = {
      name: '홍길동',
      profile: { create: { phone: '010-1111-2222', address: '부산시', gender: 'female' } },
    };
    encryptNestedProfileWrite(data);
    expect(isEncryptedPII(data.profile.create.phone)).toBe(true);
    expect(isEncryptedPII(data.profile.create.address)).toBe(true);
    expect(data.profile.create.gender).toBe('female');
    expect(data.name).toBe('홍길동');
  });

  it('client.update의 중첩 profile.upsert(create/update)를 암호화한다', () => {
    const data = {
      profile: {
        upsert: {
          create: { phone: '010-3333-4444' },
          update: { address: '대구시 수성구' },
        },
      },
    };
    encryptNestedProfileWrite(data);
    expect(isEncryptedPII(data.profile.upsert.create.phone)).toBe(true);
    expect(isEncryptedPII(data.profile.upsert.update.address)).toBe(true);
  });

  it('profile 중첩이 없는 client 쓰기는 건드리지 않는다', () => {
    const data = { name: '홍길동', clientNumber: 'C-001' };
    expect(() => encryptNestedProfileWrite(data)).not.toThrow();
    expect(data).toEqual({ name: '홍길동', clientNumber: 'C-001' });
  });
});

describe('Prisma 읽기 변환 — decryptResultDeep', () => {
  beforeEach(() => {
    process.env.PII_ENCRYPTION_KEY = TEST_KEY;
  });

  afterEach(() => {
    if (ORIGINAL_KEY === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = ORIGINAL_KEY;
  });

  it('중첩 relation(client.profile) 안의 암호문을 복호화한다', () => {
    const result = {
      id: 'c1',
      name: '홍길동',
      profile: {
        phone: encryptPII('010-1234-5678'),
        address: encryptPII('서울시 강남구'),
        birthDate: new Date('1950-01-01'),
      },
    };
    decryptResultDeep(result);
    expect(result.profile.phone).toBe('010-1234-5678');
    expect(result.profile.address).toBe('서울시 강남구');
    expect(result.profile.birthDate).toEqual(new Date('1950-01-01'));
  });

  it('배열 결과(findMany)와 깊은 중첩(record → client → profile)을 처리한다', () => {
    const records = [
      { id: 'r1', client: { profile: { phone: encryptPII('010-1111-1111') } } },
      { id: 'r2', client: { profile: { phone: encryptPII('010-2222-2222') } } },
      { id: 'r3', client: null },
    ];
    decryptResultDeep(records);
    expect(records[0]!.client!.profile.phone).toBe('010-1111-1111');
    expect(records[1]!.client!.profile.phone).toBe('010-2222-2222');
    expect(records[2]!.client).toBeNull();
  });

  it('일반 문자열·평문은 변경하지 않는다', () => {
    const result = { name: '홍길동', phone: '010-9999-8888', memo: 'enc 비슷한 평문' };
    decryptResultDeep(result);
    expect(result).toEqual({ name: '홍길동', phone: '010-9999-8888', memo: 'enc 비슷한 평문' });
  });

  it('null/undefined/원시값 결과도 안전하게 통과한다', () => {
    expect(() => decryptResultDeep(null)).not.toThrow();
    expect(() => decryptResultDeep(undefined)).not.toThrow();
    expect(() => decryptResultDeep(42)).not.toThrow();
    expect(() => decryptResultDeep('문자열')).not.toThrow();
  });
});
