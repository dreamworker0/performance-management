import { randomBytes } from 'node:crypto';
import { prisma } from './prisma.js';

// 혼동되기 쉬운 문자 제거: 0/O, 1/I/L
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const MAX_RETRIES = 5;

function randomBlock(len: number): string {
  const bytes = randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

// "K8M3-A2D9" 형식의 8자리(하이픈 포함 9자) 영숫자 코드
function generate(): string {
  return `${randomBlock(4)}-${randomBlock(4)}`;
}

// 기관별 UNIQUE 충돌 검사·재시도. 5회 실패 시 throw.
export async function generateClientNumber(organizationId: string): Promise<string> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const candidate = generate();
    const exists = await prisma.client.findUnique({
      where: { organizationId_clientNumber: { organizationId, clientNumber: candidate } },
      select: { id: true },
    });
    if (!exists) return candidate;
  }
  throw new Error(`clientNumber 생성 실패: ${MAX_RETRIES}회 충돌`);
}
