import { prisma } from '../lib/prisma.js';
import { baseNameKey, birthDateToISO, normalizePhone } from '../lib/clientMatch.js';

/** 실적 엑셀 일괄 등록에서 "같은 사람인가요?"를 묻기 위한 후보 한 명. */
export interface NameCandidate {
  clientNumber: string;
  name: string;
  birthDate: string | null;
  /** 연락처 끝 4자리만 — 전체 번호는 보내지 않는다(직원 권한도 이 화면을 쓴다). */
  phoneLast4: string | null;
  district: string | null;
  status: string;
}

const CANDIDATE_ROWS_MAX = 5000;

export interface NameCandidateResult {
  name: string;
  candidates: NameCandidate[];
}

/**
 * 엑셀에 적힌 이름마다, 이름이 같거나 끝의 구분 글자(A·B·숫자)만 다른 이용자를 모은다.
 * 조회는 기관 안에서만 하고, 사람을 고르는 것은 화면에서 사용자가 한다.
 */
export async function findNameCandidates(
  organizationId: string,
  names: string[],
): Promise<NameCandidateResult[]> {
  const uniqueNames = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
  const bases = Array.from(new Set(uniqueNames.map(baseNameKey))).filter(Boolean);
  if (bases.length === 0) return uniqueNames.map((name) => ({ name, candidates: [] }));

  const clients = await prisma.client.findMany({
    where: {
      organizationId,
      OR: bases.map((base) => ({ name: { startsWith: base } })),
    },
    select: {
      clientNumber: true,
      name: true,
      status: true,
      profile: {
        select: { birthDate: true, phone: true, adminDistrict: { select: { name: true } } },
      },
    },
    orderBy: [{ name: 'asc' }, { clientNumber: 'asc' }],
    // 두 글자 이름이 많으면 startsWith가 넓게 걸린다 — 응답이 끝없이 커지지 않게 상한을 둔다.
    take: CANDIDATE_ROWS_MAX,
  });

  const byBase = new Map<string, NameCandidate[]>();
  for (const c of clients) {
    const digits = normalizePhone(c.profile?.phone ?? null);
    const candidate: NameCandidate = {
      clientNumber: c.clientNumber,
      name: c.name,
      birthDate: birthDateToISO(c.profile?.birthDate ?? null),
      phoneLast4: digits && digits.length >= 7 ? digits.slice(-4) : null,
      district: c.profile?.adminDistrict?.name ?? null,
      status: c.status,
    };
    const key = baseNameKey(c.name);
    const list = byBase.get(key) ?? [];
    list.push(candidate);
    byBase.set(key, list);
  }

  return uniqueNames.map((name) => ({ name, candidates: byBase.get(baseNameKey(name)) ?? [] }));
}
