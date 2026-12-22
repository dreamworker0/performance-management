// 이용자 개인정보(연락처·주소) 애플리케이션 레벨 암호화 유틸 — AES-256-GCM
//
// 저장 형식: enc:v1:<base64(iv)>:<base64(authTag)>:<base64(ciphertext)>
//
// 동작 원칙:
// - PII_ENCRYPTION_KEY(base64 인코딩 32바이트)가 없으면 암·복호화 모두 no-op으로 평문 통과.
//   로컬 개발·단위 테스트 편의를 위한 동작이며, 운영에서는 반드시 키를 설정해야 한다.
// - 복호화는 enc:v1: 접두사가 있을 때만 시도 — 키 도입 전에 저장된 평문 데이터와 공존 가능.
// - 암호화 대상에서 birthDate는 제외한다. 중복 이용자 탐지의 DB 등치 필터(clients.ts)와
//   연령대 통계 계산에 쓰여 암호화 시 기능이 깨지고, 개인정보 안전성 확보조치 기준의
//   필수 암호화 대상(고유식별정보·비밀번호·바이오정보)에도 해당하지 않는다.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { logger } from './logger.js';
import { computePhoneSearchHashes } from './phoneSearchIndex.js';

const PREFIX = 'enc:v1:';
let warnedNoKey = false;

function getKey(): Buffer | null {
  const raw = process.env.PII_ENCRYPTION_KEY;
  if (!raw) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      if (process.env.NODE_ENV === 'production') {
        logger.error('PII_ENCRYPTION_KEY 미설정 — 개인정보가 평문으로 저장됩니다. 운영 환경에서는 반드시 설정하세요');
      } else {
        logger.warn('PII_ENCRYPTION_KEY 미설정 — 개인정보 암호화 비활성 (개발 모드)');
      }
    }
    return null;
  }
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    if (!warnedNoKey) {
      warnedNoKey = true;
      logger.error('PII_ENCRYPTION_KEY가 base64 인코딩 32바이트가 아님 — 암호화 비활성');
    }
    return null;
  }
  return key;
}

/**
 * 키 회전용 구(舊) 키. 미설정이면 null.
 *
 * 회전 절차: PII_ENCRYPTION_KEY_OLD에 기존 키를 옮기고 PII_ENCRYPTION_KEY에 새 키를 넣는다.
 * 그 상태로 배포하면 쓰기는 새 키, 읽기는 새 키 실패 시 구키로 폴백하므로 서비스가 끊기지 않는다.
 * 재암호화 배치(scripts/reencrypt-pii.ts)를 완주한 뒤 PII_ENCRYPTION_KEY_OLD를 제거한다.
 * 이 폴백이 없으면 회전 시 선택지가 "서비스 중단"뿐이 된다.
 */
let warnedBadOldKey = false;
function getOldKey(): Buffer | null {
  const raw = process.env.PII_ENCRYPTION_KEY_OLD;
  if (!raw) return null;
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) {
    if (!warnedBadOldKey) {
      warnedBadOldKey = true;
      logger.error('PII_ENCRYPTION_KEY_OLD가 base64 인코딩 32바이트가 아님 — 폴백 비활성');
    }
    return null;
  }
  return key;
}

// 운영 환경에서 PII 암호화 키가 올바르게 설정됐는지 검증한다.
// production에서 키가 없거나 base64 32바이트가 아니면 throw — 개인정보가 조용히 평문으로
// 저장되는 fail-open을 막고, 잘못된 배포가 평문으로 뜨는 대신 부팅 단계에서 즉시 실패시킨다(fail-closed).
// 개발·테스트는 no-op — getKey()의 기존 no-op 경고 동작을 유지해 로컬 편의·단위 테스트와 호환.
export function assertPiiKeyConfigured(): void {
  if (process.env.NODE_ENV !== 'production') return;
  const raw = process.env.PII_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      '[PII] PII_ENCRYPTION_KEY 미설정 — 운영 환경에서 개인정보 평문 저장을 막기 위해 부팅을 중단합니다.',
    );
  }
  if (Buffer.from(raw, 'base64').length !== 32) {
    throw new Error(
      '[PII] PII_ENCRYPTION_KEY가 base64 인코딩 32바이트가 아님 — 부팅을 중단합니다.',
    );
  }
}

export function isEncryptedPII(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX);
}

export function encryptPII(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value === '') return '';
  if (isEncryptedPII(value)) return value; // 이중 암호화 방지
  const key = getKey();
  if (!key) return value;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

// ── Prisma 확장용 변환 헬퍼 (lib/prisma.ts에서 사용) ────────────────

// ClientProfile의 암호화 대상 필드
export const PROFILE_PII_FIELDS = ['phone', 'address'] as const;

// 연락처를 쓸 때 검색 표식(phoneHash·phoneLast4Hash)을 함께 채운다(lib/phoneSearchIndex.ts).
// 쓰기 지점마다 붙이면 새 코드가 빠뜨리므로 암호화와 같은 자리에서 한다.
// 이미 암호문인 값(재암호화 배치 등)은 평문을 모르므로 표식을 건드리지 않는다.
function fillPhoneSearchHashes(obj: Record<string, unknown>): void {
  const v = obj.phone;
  let plain: string | null | undefined;
  if (v === null || typeof v === 'string') plain = v;
  else if (v && typeof v === 'object' && 'set' in v) {
    const set = (v as { set?: unknown }).set;
    if (set === null || typeof set === 'string') plain = set;
  }
  if (plain === undefined || isEncryptedPII(plain)) return;
  const hashes = computePhoneSearchHashes(plain);
  obj.phoneHash = hashes.phoneHash;
  obj.phoneLast4Hash = hashes.phoneLast4Hash;
}

// create/update data 객체의 PII 필드를 제자리 암호화. { set: ... } 형태도 처리.
export function encryptProfileWriteData(data: unknown): void {
  if (!data || typeof data !== 'object') return;
  const obj = data as Record<string, unknown>;
  fillPhoneSearchHashes(obj);
  for (const field of PROFILE_PII_FIELDS) {
    const v = obj[field];
    if (typeof v === 'string') {
      obj[field] = encryptPII(v);
    } else if (v && typeof v === 'object' && typeof (v as { set?: unknown }).set === 'string') {
      (v as { set: string | null }).set = encryptPII((v as { set: string }).set);
    }
  }
}

// client.* 쿼리의 중첩 profile 쓰기(create/update/upsert/connectOrCreate) 처리
export function encryptNestedProfileWrite(data: unknown): void {
  if (!data || typeof data !== 'object') return;
  const profile = (data as { profile?: unknown }).profile;
  if (!profile || typeof profile !== 'object') return;
  const p = profile as Record<string, unknown>;
  encryptProfileWriteData(p.create);
  encryptProfileWriteData(p.update);
  const upsert = p.upsert as Record<string, unknown> | undefined;
  if (upsert && typeof upsert === 'object') {
    encryptProfileWriteData(upsert.create);
    encryptProfileWriteData(upsert.update);
  }
  const connectOrCreate = p.connectOrCreate as Record<string, unknown> | undefined;
  if (connectOrCreate && typeof connectOrCreate === 'object') {
    encryptProfileWriteData(connectOrCreate.create);
  }
}

// 쿼리 결과를 깊이 순회하며 암호문 문자열만 제자리 복호화.
// enc:v1: 접두사로만 치환하므로 일반 문자열·JSON 필드는 건드리지 않는다.
export function decryptResultDeep(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) decryptResultDeep(item);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (node instanceof Date || node instanceof Uint8Array) return;
  const obj = node as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (typeof v === 'string') {
      if (isEncryptedPII(v)) obj[key] = decryptPII(v);
    } else if (v && typeof v === 'object') {
      decryptResultDeep(v);
    }
  }
}

/** 주어진 키로 한 번 복호화를 시도한다. 실패하면 null. */
function tryDecrypt(value: string, key: Buffer): string | null {
  try {
    const [ivB64, tagB64, dataB64] = value.slice(PREFIX.length).split(':');
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

export function decryptPII(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (!isEncryptedPII(value)) return value; // 키 도입 전 저장된 평문
  const key = getKey();
  if (!key) {
    logger.error('암호문이 존재하나 PII_ENCRYPTION_KEY 미설정 — 복호화 불가');
    return null;
  }

  const withCurrent = tryDecrypt(value, key);
  if (withCurrent !== null) return withCurrent;

  // 키 회전 중이라면 구키로 저장된 암호문이 섞여 있다. 신키 실패 시 구키로 재시도해
  // 재암호화 배치가 도는 동안에도 읽기가 끊기지 않게 한다(회전 절차는 OPERATIONS.md).
  const oldKey = getOldKey();
  if (oldKey) {
    const withOld = tryDecrypt(value, oldKey);
    if (withOld !== null) return withOld;
  }

  // 키 불일치·데이터 손상 — 깨진 암호문을 그대로 노출하느니 null을 돌려준다
  logger.error({ triedOldKey: Boolean(oldKey) }, 'PII 복호화 실패 — 보유한 키로 모두 복호화되지 않았습니다');
  return null;
}
