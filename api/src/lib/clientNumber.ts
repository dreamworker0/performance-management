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

/**
 * 이용자번호를 한 번에 여러 개 만든다.
 *
 * 배경: 일괄 등록은 행마다 generateClientNumber()를 불렀고, 그 안의 중복 검사는 매번
 * DB 왕복이었다. Cloud Run(서울)과 Neon(싱가포르) 사이 왕복이 100ms 안팎이라
 * 200행이면 이 검사만으로 20초가 넘게 든다. 기존 번호를 한 번에 읽어 메모리에서
 * 대조하면 왕복이 1회로 줄고, 남는 경합은 DB의 UNIQUE 제약이 잡는다(P2002 → 행 실패).
 */
export async function generateClientNumbers(
  organizationId: string,
  count: number,
): Promise<string[]> {
  if (count <= 0) return [];
  const existing = await prisma.client.findMany({
    where: { organizationId },
    select: { clientNumber: true },
  });
  const taken = new Set(existing.map((c) => c.clientNumber));

  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let candidate = generate();
    let attempt = 1;
    while (taken.has(candidate)) {
      if (attempt >= MAX_RETRIES) {
        throw new Error(`clientNumber 생성 실패: ${MAX_RETRIES}회 충돌`);
      }
      candidate = generate();
      attempt++;
    }
    taken.add(candidate);
    out.push(candidate);
  }
  return out;
}
