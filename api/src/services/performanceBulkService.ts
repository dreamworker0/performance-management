import { prisma } from '../lib/prisma.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { assertBulkRowLimit, chunk } from '../lib/bulkLimits.js';
import { isCategoryScopedRole, type Role } from '../middleware/auth.js';

// 일괄 등록 호출자 컨텍스트 — 라우트의 AuthenticatedRequest에서 필요한 필드만 추린다.
export interface BulkContext {
  organizationId: string;
  role: Role;
  uid: string;
  teamId?: string | null;
}

type RowError = { index: number; message: string };

export type BulkCreateResult =
  | { ok: true; added: number; requested: number }
  | { ok: false; errors: RowError[] };

// 일괄 등록 공통 행 타입 (라우트 Zod 스키마 출력과 구조 호환)
export interface AggregateRow {
  categoryId: string;
  date: string;
  session: number;
  freeMaleCount: number;
  freeFemaleCount: number;
  paidMaleCount: number;
  paidFemaleCount: number;
  extraValues?: Record<string, string | number>;
  note?: string | null;
}

export interface IndividualRow {
  categoryId: string;
  date: string;
  session: number;
  clientNumber?: string;
  clientName?: string;
  clientBirthDate?: string;
  isPaid?: boolean | null;
  note?: string | null;
}

export interface PartnerRow {
  categoryId: string;
  date: string;
  session: number;
  partnerName: string;
  headCount: number;
  isPaid?: boolean | null;
  note?: string | null;
}

type ScopedCategory = {
  name: string;
  isLeaf: boolean;
  assignedUserIds: string[];
  assignedTeamIds: string[];
  instructorUserIds: string[];
  fiscalYear: number;
};

// 행별 카테고리 검증 공통 — 존재·leaf·담당(관리자 외 전 역할)·회계연도 일치를 순서대로 확인.
// 통과 시 null, 실패 시 사람이 읽을 메시지를 반환한다. (세 일괄 등록이 동일 규칙 공유)
function categoryRowError(
  category: ScopedCategory | undefined,
  ctx: BulkContext,
  date: string,
  rowNo: number,
): string | null {
  if (!category) return `${rowNo}행: 사업을 찾을 수 없습니다.`;
  if (!category.isLeaf) return `${rowNo}행: 실적은 사업 단위(leaf)에만 입력할 수 있습니다. (${category.name})`;
  if (isCategoryScopedRole(ctx.role)) {
    const isPersonalAssignee = category.assignedUserIds.includes(ctx.uid);
    const isInstructor = category.instructorUserIds.includes(ctx.uid);
    const teamId = ctx.teamId ?? null;
    const isTeamAssignee = teamId ? category.assignedTeamIds.includes(teamId) : false;
    const isUnassigned =
      category.assignedUserIds.length === 0 &&
      category.assignedTeamIds.length === 0 &&
      category.instructorUserIds.length === 0;
    if (!isPersonalAssignee && !isInstructor && !isTeamAssignee && !isUnassigned) {
      return `${rowNo}행: 담당 사업이 아닙니다. (${category.name})`;
    }
  }
  const fy = fiscalYearOf(new Date(date + 'T00:00:00Z'));
  if (category.fiscalYear !== fy) {
    return `${rowNo}행: 사업이 ${category.fiscalYear}년도용이라 ${fy}년도 일자(${date})로는 입력할 수 없습니다.`;
  }
  return null;
}

// 행에 등장한 카테고리들을 한 번에 조회해 id→카테고리 맵으로 반환.
async function loadCategoryMap(organizationId: string, categoryIds: string[]) {
  const uniqueIds = Array.from(new Set(categoryIds));
  const categories = await prisma.category.findMany({
    where: { id: { in: uniqueIds }, organizationId },
    select: {
      id: true,
      name: true,
      isLeaf: true,
      assignedUserIds: true,
      assignedTeamIds: true,
      instructorUserIds: true,
      fiscalYear: true,
    },
  });
  return new Map(categories.map((c) => [c.id, c]));
}

/**
 * 일괄 등록 (대량 집계 AGGREGATE) — 행마다 사업·날짜·4칸·메모가 다를 수 있음.
 * 1행이라도 검증 실패 시 전체 거부.
 */
export async function bulkCreateAggregate(ctx: BulkContext, rows: AggregateRow[]): Promise<BulkCreateResult> {
  assertBulkRowLimit(rows.length, '실적');
  const categoryMap = await loadCategoryMap(ctx.organizationId, rows.map((row) => row.categoryId));

  const errors: RowError[] = [];
  rows.forEach((row, i) => {
    const err = categoryRowError(categoryMap.get(row.categoryId), ctx, row.date, i + 1);
    if (err) { errors.push({ index: i, message: err }); return; }
    const sum = row.freeMaleCount + row.freeFemaleCount + row.paidMaleCount + row.paidFemaleCount;
    if (sum === 0 && !row.note?.trim()) {
      errors.push({ index: i, message: `${i + 1}행: 인원(4칸 중 하나) 또는 메모는 최소 하나 입력해야 합니다.` });
      return;
    }
  });

  if (errors.length > 0) return { ok: false, errors };

  const records = rows.map((row) => ({
    organizationId: ctx.organizationId,
    categoryId: row.categoryId,
    date: new Date(row.date),
    session: row.session,
    recordType: 'AGGREGATE' as const,
    freeMaleCount: row.freeMaleCount,
    freeFemaleCount: row.freeFemaleCount,
    paidMaleCount: row.paidMaleCount,
    paidFemaleCount: row.paidFemaleCount,
    extraValues: row.extraValues ?? undefined,
    note: row.note?.trim() || null,
    createdById: ctx.uid,
  }));

  // 청크로 나눠 INSERT — 상한(2,000행)에 가까운 배치를 단일 INSERT로 보내면
  // 파라미터 수가 커져 드라이버·DB 양쪽에서 불리하다.
  let added = 0;
  for (const part of chunk(records)) {
    const result = await prisma.performanceRecord.createMany({ data: part });
    added += result.count;
  }
  return { ok: true, added, requested: rows.length };
}

/**
 * 일괄 등록 (개별 INDIVIDUAL) — 이용자번호 또는 이름(+생년월일)으로 매칭.
 * 1행이라도 검증·매칭 실패 시 전체 거부.
 */
export async function bulkCreateIndividual(ctx: BulkContext, rows: IndividualRow[]): Promise<BulkCreateResult> {
  assertBulkRowLimit(rows.length, '실적');
  const categoryMap = await loadCategoryMap(ctx.organizationId, rows.map((row) => row.categoryId));

  // 이용자 일괄 조회: 사용 후보(번호 + 이름) 모두 한 번에 끌어옴
  const candidateNumbers = Array.from(new Set(rows.map((row) => row.clientNumber).filter((v): v is string => !!v)));
  const candidateNames = Array.from(new Set(rows.map((row) => row.clientName).filter((v): v is string => !!v)));
  const orFilters: Array<Record<string, unknown>> = [];
  if (candidateNumbers.length > 0) orFilters.push({ clientNumber: { in: candidateNumbers } });
  if (candidateNames.length > 0) orFilters.push({ name: { in: candidateNames } });
  const candidates = orFilters.length === 0
    ? []
    : await prisma.client.findMany({
        where: { organizationId: ctx.organizationId, OR: orFilters },
        select: {
          id: true,
          clientNumber: true,
          name: true,
          profile: { select: { birthDate: true } },
        },
      });
  const byNumber = new Map<string, typeof candidates[number]>();
  const byName = new Map<string, typeof candidates>();
  for (const c of candidates) {
    if (c.clientNumber) byNumber.set(c.clientNumber, c);
    const arr = byName.get(c.name) ?? [];
    arr.push(c);
    byName.set(c.name, arr);
  }

  const errors: RowError[] = [];
  const resolvedClientIds: string[] = [];

  rows.forEach((row, i) => {
    const rowNo = i + 1;
    const catErr = categoryRowError(categoryMap.get(row.categoryId), ctx, row.date, rowNo);
    if (catErr) { errors.push({ index: i, message: catErr }); resolvedClientIds.push(''); return; }

    let resolved: { id: string } | null = null;
    if (row.clientNumber) {
      const hit = byNumber.get(row.clientNumber);
      if (!hit) { errors.push({ index: i, message: `${rowNo}행: 이용자번호 "${row.clientNumber}"를 찾을 수 없습니다.` }); resolvedClientIds.push(''); return; }
      resolved = { id: hit.id };
    } else if (row.clientName) {
      const matches = byName.get(row.clientName) ?? [];
      if (matches.length === 0) { errors.push({ index: i, message: `${rowNo}행: 이용자 "${row.clientName}"를 찾을 수 없습니다.` }); resolvedClientIds.push(''); return; }
      if (matches.length > 1) {
        // 생년월일로 추가 식별 시도
        if (!row.clientBirthDate) {
          errors.push({ index: i, message: `${rowNo}행: 이용자 "${row.clientName}"가 ${matches.length}명입니다. 이용자번호 또는 생년월일로 식별해주세요.` });
          resolvedClientIds.push('');
          return;
        }
        const narrowed = matches.filter((m) => m.profile?.birthDate && m.profile.birthDate.toISOString().slice(0, 10) === row.clientBirthDate);
        if (narrowed.length === 0) {
          errors.push({ index: i, message: `${rowNo}행: 이용자 "${row.clientName}" 중 생년월일 ${row.clientBirthDate}이 일치하는 사람이 없습니다.` });
          resolvedClientIds.push('');
          return;
        }
        if (narrowed.length > 1) {
          errors.push({ index: i, message: `${rowNo}행: 이용자 "${row.clientName}"(${row.clientBirthDate})이 여전히 ${narrowed.length}명입니다. 이용자번호로 식별해주세요.` });
          resolvedClientIds.push('');
          return;
        }
        resolved = { id: narrowed[0]!.id };
      } else {
        resolved = { id: matches[0]!.id };
      }
    }
    if (!resolved) { errors.push({ index: i, message: `${rowNo}행: 이용자 정보가 비어 있습니다.` }); resolvedClientIds.push(''); return; }
    resolvedClientIds.push(resolved.id);
  });

  if (errors.length > 0) return { ok: false, errors };

  const records = rows.map((row, i) => ({
    organizationId: ctx.organizationId,
    categoryId: row.categoryId,
    date: new Date(row.date),
    session: row.session,
    recordType: 'INDIVIDUAL' as const,
    clientId: resolvedClientIds[i]!,
    isPaid: row.isPaid ?? null,
    note: row.note?.trim() || null,
    createdById: ctx.uid,
  }));

  let added = 0;
  for (const part of chunk(records)) {
    const result = await prisma.performanceRecord.createMany({ data: part, skipDuplicates: true });
    added += result.count;
  }
  return { ok: true, added, requested: rows.length };
}

/**
 * 일괄 등록 (단체 PARTNER) — 단체는 name으로 매칭. 없으면 오류.
 * 1행이라도 검증·매칭 실패 시 전체 거부.
 */
export async function bulkCreatePartner(ctx: BulkContext, rows: PartnerRow[]): Promise<BulkCreateResult> {
  assertBulkRowLimit(rows.length, '실적');
  const categoryMap = await loadCategoryMap(ctx.organizationId, rows.map((row) => row.categoryId));

  const partnerNames = Array.from(new Set(rows.map((row) => row.partnerName)));
  const partners = await prisma.partnerOrganization.findMany({
    where: { organizationId: ctx.organizationId, name: { in: partnerNames } },
    select: { id: true, name: true },
  });
  const partnerByName = new Map(partners.map((p) => [p.name, p]));

  const errors: RowError[] = [];
  const resolvedPartnerIds: string[] = [];

  rows.forEach((row, i) => {
    const rowNo = i + 1;
    const catErr = categoryRowError(categoryMap.get(row.categoryId), ctx, row.date, rowNo);
    if (catErr) { errors.push({ index: i, message: catErr }); resolvedPartnerIds.push(''); return; }
    const partner = partnerByName.get(row.partnerName);
    if (!partner) {
      errors.push({ index: i, message: `${rowNo}행: 단체 "${row.partnerName}"를 찾을 수 없습니다. 단체 관리에서 먼저 등록하세요.` });
      resolvedPartnerIds.push('');
      return;
    }
    resolvedPartnerIds.push(partner.id);
  });

  if (errors.length > 0) return { ok: false, errors };

  const records = rows.map((row, i) => ({
    organizationId: ctx.organizationId,
    categoryId: row.categoryId,
    date: new Date(row.date),
    session: row.session,
    recordType: 'PARTNER' as const,
    partnerId: resolvedPartnerIds[i]!,
    headCount: row.headCount,
    isPaid: row.isPaid ?? null,
    note: row.note?.trim() || null,
    createdById: ctx.uid,
  }));

  let added = 0;
  for (const part of chunk(records)) {
    const result = await prisma.performanceRecord.createMany({ data: part, skipDuplicates: true });
    added += result.count;
  }
  return { ok: true, added, requested: rows.length };
}
