/**
 * PII 키 회전(구키 폴백) 검증.
 *
 * 회전 중에는 신키로 저장된 암호문과 구키로 저장된 암호문이 DB에 섞여 있다.
 * 읽기가 구키로 폴백하지 않으면 재암호화 배치가 도는 동안 서비스가 끊긴다.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { randomBytes } from 'node:crypto';

const KEY_A = randomBytes(32).toString('base64');
const KEY_B = randomBytes(32).toString('base64');

// pii 모듈은 키를 캐시하지 않고 호출마다 process.env를 다시 읽으므로,
// 정적 import 하나로 회전 전/후 상태를 모두 검증할 수 있다.
import { encryptPII, decryptPII } from '../lib/pii.js';

describe('PII 키 회전', () => {
  const original = {
    key: process.env.PII_ENCRYPTION_KEY,
    old: process.env.PII_ENCRYPTION_KEY_OLD,
  };

  beforeEach(() => {
    delete process.env.PII_ENCRYPTION_KEY;
    delete process.env.PII_ENCRYPTION_KEY_OLD;
  });

  afterEach(() => {
    if (original.key === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = original.key;
    if (original.old === undefined) delete process.env.PII_ENCRYPTION_KEY_OLD;
    else process.env.PII_ENCRYPTION_KEY_OLD = original.old;
  });

  it('구키로 암호화한 값을 신키 전환 후에도 읽는다', async () => {
    // 1) 구키 시절 저장
    process.env.PII_ENCRYPTION_KEY = KEY_A;
    const ciphertext = encryptPII('010-1234-5678');
    expect(ciphertext).toMatch(/^enc:v1:/);

    // 2) 회전: 신키를 앞으로, 구키를 OLD로
    process.env.PII_ENCRYPTION_KEY = KEY_B;
    process.env.PII_ENCRYPTION_KEY_OLD = KEY_A;

    expect(decryptPII(ciphertext)).toBe('010-1234-5678');
  });

  it('신키로 저장한 값도 회전 상태에서 정상 복호화된다', async () => {
    process.env.PII_ENCRYPTION_KEY = KEY_B;
    process.env.PII_ENCRYPTION_KEY_OLD = KEY_A;

    const ciphertext = encryptPII('서울특별시 종로구 세종대로 1');
    expect(decryptPII(ciphertext)).toBe('서울특별시 종로구 세종대로 1');
  });

  it('구키가 없으면 구키 암호문은 복호화되지 않는다 (평문 노출 대신 null)', async () => {
    process.env.PII_ENCRYPTION_KEY = KEY_A;
    const ciphertext = encryptPII('010-9999-8888');

    process.env.PII_ENCRYPTION_KEY = KEY_B;
    delete process.env.PII_ENCRYPTION_KEY_OLD;

    expect(decryptPII(ciphertext)).toBeNull();
  });

  it('구키가 32바이트가 아니면 폴백을 쓰지 않는다', async () => {
    process.env.PII_ENCRYPTION_KEY = KEY_A;
    const ciphertext = encryptPII('010-7777-6666');

    process.env.PII_ENCRYPTION_KEY = KEY_B;
    process.env.PII_ENCRYPTION_KEY_OLD = Buffer.from('too-short').toString('base64');

    expect(decryptPII(ciphertext)).toBeNull();
  });

  it('평문(키 도입 전 데이터)은 회전과 무관하게 그대로 통과한다', async () => {
    process.env.PII_ENCRYPTION_KEY = KEY_B;
    process.env.PII_ENCRYPTION_KEY_OLD = KEY_A;

    expect(decryptPII('010-0000-0000')).toBe('010-0000-0000');
  });
});
