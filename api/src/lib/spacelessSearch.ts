import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';

/**
 * 띄어쓰기와 상관없는 이름 검색.
 *
 * "1인가구커뮤니티"로 찾아도 "1인가구 커뮤니티"가 걸려야 한다(현장 요청, 2026-10).
 * Prisma `contains`는 글자 그대로 비교하므로 DB 쪽 값의 공백을 지울 수 없다 —
 * 그래서 공백을 지운 이름으로 id만 먼저 찾고, 본 쿼리는 그 id로 좁힌다.
 *
 * 이름 컬럼(이용자·단체·직원·사업)에만 쓴다. 암호화된 PII(연락처·주소)는
 * DB에서 비교할 수 없으니 여기에 넣지 않는다(.agent/rules/pii-encryption.md).
 */

/** 공백을 모두 지운 검색어. 남는 글자가 없으면 null. */
export function compactSearchTerm(q: string | undefined | null): string | null {
  const compact = (q ?? '').replace(/\s+/g, '');
  return compact ? compact : null;
}

/** ILIKE 패턴 — 검색어 안의 %·_·\ 는 와일드카드가 아니라 글자로 찾는다. */
export function spacelessLikePattern(compact: string): string {
  return `%${compact.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

// 공백 정규식은 '\s' 대신 POSIX 클래스로 쓴다 — 템플릿 리터럴 안의 '\s'는 's'로 바뀐다.
const stripSpaces = (column: string) => Prisma.raw(`regexp_replace(${column}, '[[:space:]]', '', 'g')`);

export interface SpacelessNameMatches {
  clientIds: string[];
  partnerIds: string[];
  userIds: string[];
  categoryIds: string[];
}

/**
 * 공백을 지운 이름이 검색어를 포함하는 이용자·단체·직원·사업 id를 한 번에 찾는다.
 * 모든 갈래가 organizationId로 묶인다(절대 규칙 1).
 */
export async function findSpacelessNameMatches(
  organizationId: string,
  compact: string,
): Promise<SpacelessNameMatches> {
  const pattern = spacelessLikePattern(compact);
  const rows = await prisma.$queryRaw<Array<{ kind: string; id: string }>>`
    SELECT 'client' AS kind, "id" FROM "clients"
      WHERE "organizationId" = ${organizationId} AND ${stripSpaces('"name"')} ILIKE ${pattern}
    UNION ALL
    SELECT 'partner' AS kind, "id" FROM "partner_organizations"
      WHERE "organizationId" = ${organizationId} AND ${stripSpaces('"name"')} ILIKE ${pattern}
    UNION ALL
    SELECT 'user' AS kind, "id" FROM "users"
      WHERE "organizationId" = ${organizationId} AND ${stripSpaces('"name"')} ILIKE ${pattern}
    UNION ALL
    SELECT 'category' AS kind, "id" FROM "categories"
      WHERE "organizationId" = ${organizationId} AND ${stripSpaces('"name"')} ILIKE ${pattern}
  `;
  const result: SpacelessNameMatches = { clientIds: [], partnerIds: [], userIds: [], categoryIds: [] };
  for (const r of rows) {
    if (r.kind === 'client') result.clientIds.push(r.id);
    else if (r.kind === 'partner') result.partnerIds.push(r.id);
    else if (r.kind === 'user') result.userIds.push(r.id);
    else if (r.kind === 'category') result.categoryIds.push(r.id);
  }
  return result;
}

/** 이용자 검색 — 이름이나 이용자번호가 공백 무시로 걸리는 이용자 id. */
export async function findSpacelessClientIds(organizationId: string, compact: string): Promise<string[]> {
  const pattern = spacelessLikePattern(compact);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "clients"
      WHERE "organizationId" = ${organizationId}
        AND (${stripSpaces('"name"')} ILIKE ${pattern} OR ${stripSpaces('"clientNumber"')} ILIKE ${pattern})
  `;
  return rows.map((r) => r.id);
}

/** 단체 검색 — 이름이 공백 무시로 걸리는 단체 id. */
export async function findSpacelessPartnerIds(organizationId: string, compact: string): Promise<string[]> {
  const pattern = spacelessLikePattern(compact);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "partner_organizations"
      WHERE "organizationId" = ${organizationId} AND ${stripSpaces('"name"')} ILIKE ${pattern}
  `;
  return rows.map((r) => r.id);
}
