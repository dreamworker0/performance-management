// 이용자 연락처 검색용 표식(blind index).
//
// 연락처는 AES-256-GCM 암호문으로 저장돼 DB에서 비교할 수 없다(lib/pii.ts — 랜덤 IV라 같은 번호도
// 매번 다른 암호문이 된다). 그래서 쓰기 때마다 숫자만 남긴 번호로 HMAC 표식 둘을 함께 저장한다.
//   - phoneHash      : 전체 번호  → "010-1234-5678"·"01012345678" 어느 쪽으로 찾아도 걸린다
//   - phoneLast4Hash : 뒷자리 4개 → "5678"로 찾는다(여러 명이 걸릴 수 있다)
// 가운데 일부 같은 부분 일치는 이 방식으로 불가능하다.
//
// HMAC 키는 새 비밀을 만들지 않고 PII_ENCRYPTION_KEY에서 HKDF로 파생한다(용도별로 분리된 키).
// 키 회전 중(PII_ENCRYPTION_KEY_OLD 설정)에는 검색이 두 키의 표식을 모두 찾고,
// 회전을 마치면 scripts/backfill-phone-search-index.ts 로 표식을 새 키로 다시 계산한다.
//
// 키가 없는 개발·테스트 환경은 고정 개발용 키를 쓴다 — 운영은 assertPiiKeyConfigured()가
// 키 없이 부팅하지 못하게 막는다.
import { createHmac, hkdfSync } from 'node:crypto';

const HKDF_INFO = 'client-phone-search-v1';
const DEV_KEY = Buffer.from('dev-only-phone-search-index-key!');

function decodeKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  return key.length === 32 ? key : null;
}

function deriveIndexKey(piiKey: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', piiKey, Buffer.alloc(0), HKDF_INFO, 32));
}

/** 표식을 만들 키(현재 키). */
function currentIndexKey(): Buffer {
  const pii = decodeKey(process.env.PII_ENCRYPTION_KEY);
  return pii ? deriveIndexKey(pii) : DEV_KEY;
}

/** 검색할 때 맞춰 볼 키들 — 키 회전 중이면 구키 표식도 찾는다. */
function searchIndexKeys(): Buffer[] {
  const keys = [currentIndexKey()];
  const old = decodeKey(process.env.PII_ENCRYPTION_KEY_OLD);
  if (old) keys.push(deriveIndexKey(old));
  return keys;
}

function hmac(key: Buffer, label: 'full' | 'last4', digits: string): string {
  return createHmac('sha256', key).update(`${label}:${digits}`).digest('hex');
}

/** 숫자만 남긴 번호. */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? '').replace(/\D/g, '');
}

/** 전체 번호로 볼 수 있는 길이 — 02-123-4567(9자리) ~ 010-1234-5678(11자리). */
const FULL_MIN = 9;
const FULL_MAX = 11;

export interface PhoneSearchHashes {
  phoneHash: string | null;
  phoneLast4Hash: string | null;
}

/** 저장할 연락처(평문)에서 표식 둘을 만든다. 번호가 없거나 숫자가 4개 미만이면 null. */
export function computePhoneSearchHashes(phone: string | null | undefined): PhoneSearchHashes {
  const digits = phoneDigits(phone);
  const key = currentIndexKey();
  return {
    phoneHash: digits.length >= 4 ? hmac(key, 'full', digits) : null,
    phoneLast4Hash: digits.length >= 4 ? hmac(key, 'last4', digits.slice(-4)) : null,
  };
}

export type PhoneSearchCondition =
  | { phoneHash: { in: string[] } }
  | { phoneLast4Hash: { in: string[] } };

/**
 * 검색어가 연락처처럼 보이면 ClientProfile where 조건을 돌려준다. 아니면 null.
 * 하이픈·공백·점·괄호만 섞인 숫자를 연락처로 본다 — 4자리면 뒷자리, 9~11자리면 전체 번호.
 */
export function phoneSearchCondition(search: string | null | undefined): PhoneSearchCondition | null {
  const raw = (search ?? '').trim();
  if (!raw || !/^[\d\s\-.()]+$/.test(raw)) return null;
  const digits = phoneDigits(raw);
  const keys = searchIndexKeys();
  if (digits.length === 4) {
    return { phoneLast4Hash: { in: keys.map((k) => hmac(k, 'last4', digits)) } };
  }
  if (digits.length >= FULL_MIN && digits.length <= FULL_MAX) {
    return { phoneHash: { in: keys.map((k) => hmac(k, 'full', digits)) } };
  }
  return null;
}
