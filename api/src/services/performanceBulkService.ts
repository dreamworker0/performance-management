import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { joinPartnerTypeNames } from '../lib/partnerTypes.js';
import { fiscalYearOf } from '../lib/fiscalYear.js';
import { assertBulkRowLimit, BULK_TX_OPTIONS, chunk } from '../lib/bulkLimits.js';
import { isCategoryScopedRole, type Role } from '../middleware/auth.js';

type RecordInsert = Prisma.PerformanceRecordCreateManyInput;

/**
 * 청크로 나눠 INSERT 하되, 여러 청크는 한 트랜잭션에 넣는다.
 *
 * 청크마다 따로 커밋하면 중간 청크가 실패했을 때 앞 청크만 저장된 채 오류가 난다.
 * 집계형은 유일성 제약이 없어 사용자가 다시 올리면 앞부분이 두 번 들어간다.
 * 청크가 하나면 한 문장이라 이미 원자적이다 — 트랜잭션 왕복(서울↔싱가포르)을 아낀다.
 */
async function insertInChunks(records: RecordInsert[], skipDuplicates: boolean): Promise<number> {
  const parts = chunk(records);
  const opts = skipDuplicates ? { skipDuplicates: true } : {};
  if (parts.length <= 1) {
    if (!parts[0]) return 0;
    return (await prisma.performanceRecord.createMany({ data: parts[0], ...opts })).count;
  }
  return prisma.$transaction(async (tx) => {
    let added = 0;
    for (const part of parts) {
      added += (await tx.performanceRecord.createMany({ data: part, ...opts })).count;
    }
    return added;
  }, BULK_TX_OPTIONS);
}

// 일괄 등록 호출자 컨텍스트 — 라우트의 AuthenticatedRequest에서 필요한 필드만 추린다.
export interface BulkContext {
  organizationId: string;
  role: Role;
  uid: string;
  teamId?: string | null;
  /**
   * 이 요청 앞에 이미 보낸 행 수.
   *
   * 큰 파일은 프론트가 400행씩 잘라 보내므로, 청크 안의 번호(1..400)를 그대로 쓰면
   * "3번째 행"이 엑셀 1,203행을 가리키는 일이 생긴다. 오류·중복 안내의 행 번호를
   * 전체 기준으로 맞추는 데만 쓴다.
   */
  rowOffset?: number;
}

type RowError = { index: number; message: string };

// 청크 오프셋을 더한 사용자용 행 번호(1-based).
function rowNoOf(ctx: BulkContext, i: number): number {
  return (ctx.rowOffset ?? 0) + i + 1;
}

/**
 * 중복이라 등록하지 않은 행.
 *
 * 예전에는 createMany(skipDuplicates)가 조용히 걸러내서, 60행을 올렸는데 55건만
 * 등록돼도 어느 행이 빠졌는지 알 수 없었다. 어떤 행이 왜 빠졌는지 돌려준다.
 */
export type BulkSkippedRow = {
  /** 0-based 행 인덱스 */
  index: number;
  /** 화면에 보여줄 행 번호(1-based) */
  rowNo: number;
  /** 어떤 실적인지 — "홍길동 · 2026-08-01 · 1회차" */
  label: string;
  reason: string;
};

export type BulkCreateResult =
  | { ok: true; added: number; requested: number; skipped: BulkSkippedRow[] }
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
  /** 성별 미상 — 옛 화면·옛 엑셀 양식은 보내지 않는다. */
  freeUnknownCount?: number;
  paidUnknownCount?: number;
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
  /**
   * 화면에서 고른 단체. 있으면 이것으로 찾는다.
   *
   * 단체명은 유형별로만 유일해서(상가 "미누플레르"와 후원처 "미누플레르") 이름만으로는
   * 누구인지 못 가릴 수 있다. 목록에서 고른 경로는 id를 그대로 보낸다.
   */
  partnerId?: string;
  /** 엑셀에서 온 경로 — 이름으로 찾는다. 같은 이름이 둘 이상이면 오류로 돌려준다. */
  partnerName?: string;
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
 * 이미 등록돼 있거나 파일 안에서 겹치는 행을 골라낸다.
 *
 * DB에는 (이용자/단체, 사업, 날짜, 회차) 부분 UNIQUE 인덱스가 걸려 있어 중복 INSERT가
 * 조용히 무시된다. 무시되기 전에 어떤 행이 왜 빠지는지 알아내야 사용자에게 알려줄 수 있다.
 *
 * @param subjectField 대상 컬럼 — 개별/출석은 clientId, 단체는 partnerId
 * @param recordTypes  같은 UNIQUE 인덱스를 공유하는 유형들
 */
async function findDuplicateRows<T extends { categoryId: string; date: string; session: number }>(
  organizationId: string,
  rows: T[],
  subjectIds: string[],
  subjectField: 'clientId' | 'partnerId',
  recordTypes: Array<'INDIVIDUAL' | 'ATTENDANCE' | 'PARTNER'>,
  labelOf: (row: T, index: number) => string,
  rowOffset = 0,
): Promise<{ skipped: BulkSkippedRow[]; skippedIndexes: Set<number> }> {
  const keyOf = (subjectId: string, row: T) =>
    `${subjectId}|${row.categoryId}|${row.date}|${row.session}`;

  const existing = await prisma.performanceRecord.findMany({
    where: {
      organizationId,
      recordType: { in: recordTypes as never },
      categoryId: { in: Array.from(new Set(rows.map((r) => r.categoryId))) },
      [subjectField]: { in: Array.from(new Set(subjectIds.filter(Boolean))) },
      date: { in: Array.from(new Set(rows.map((r) => new Date(r.date)))) },
    },
    select: { categoryId: true, date: true, session: true, clientId: true, partnerId: true },
  });

  const existingKeys = new Set(
    existing.map((e) => {
      const subjectId = subjectField === 'clientId' ? e.clientId : e.partnerId;
      const dateStr = e.date.toISOString().slice(0, 10);
      return `${subjectId ?? ''}|${e.categoryId}|${dateStr}|${e.session}`;
    }),
  );

  const skipped: BulkSkippedRow[] = [];
  const skippedIndexes = new Set<number>();
  const seenInFile = new Set<string>();

  rows.forEach((row, i) => {
    const subjectId = subjectIds[i];
    if (!subjectId) return;
    const key = keyOf(subjectId, row);
    if (existingKeys.has(key)) {
      skipped.push({ index: rowOffset + i, rowNo: rowOffset + i + 1, label: labelOf(row, i), reason: '이미 등록된 실적입니다.' });
      skippedIndexes.add(i);
      return;
    }
    if (seenInFile.has(key)) {
      skipped.push({ index: rowOffset + i, rowNo: rowOffset + i + 1, label: labelOf(row, i), reason: '같은 파일 안에서 겹치는 행입니다.' });
      skippedIndexes.add(i);
      return;
    }
    seenInFile.add(key);
  });

  return { skipped, skippedIndexes };
}

/**
 * 일괄 등록 (대량 집계 AGGREGATE) — 행마다 사업·날짜·인원·메모가 다를 수 있음.
 * 1행이라도 검증 실패 시 전체 거부.
 */
export async function bulkCreateAggregate(ctx: BulkContext, rows: AggregateRow[]): Promise<BulkCreateResult> {
  assertBulkRowLimit(rows.length, '실적');
  const categoryMap = await loadCategoryMap(ctx.organizationId, rows.map((row) => row.categoryId));

  const errors: RowError[] = [];
  rows.forEach((row, i) => {
    const err = categoryRowError(categoryMap.get(row.categoryId), ctx, row.date, rowNoOf(ctx, i));
    if (err) { errors.push({ index: i, message: err }); return; }
    const sum = row.freeMaleCount + row.freeFemaleCount + row.paidMaleCount + row.paidFemaleCount
      + (row.freeUnknownCount ?? 0) + (row.paidUnknownCount ?? 0);
    if (sum === 0 && !row.note?.trim()) {
      errors.push({ index: i, message: `${rowNoOf(ctx, i)}행: 인원 또는 메모는 최소 하나 입력해야 합니다.` });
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
    freeUnknownCount: row.freeUnknownCount ?? 0,
    paidUnknownCount: row.paidUnknownCount ?? 0,
    extraValues: row.extraValues ?? undefined,
    note: row.note?.trim() || null,
    createdById: ctx.uid,
  }));

  // 청크로 나눠 INSERT — 상한(2,000행)에 가까운 배치를 단일 INSERT로 보내면
  // 파라미터 수가 커져 드라이버·DB 양쪽에서 불리하다.
  const added = await insertInChunks(records, false);
  // 집계형은 유일성 제약이 없다 — 같은 (사업, 날짜)에 여러 행을 두는 것이 정상이므로
  // 중복으로 걸러내지 않는다. (행 하나가 그날의 진행 1회를 뜻한다)
  return { ok: true, added, requested: rows.length, skipped: [] };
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
    const rowNo = rowNoOf(ctx, i);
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

  // 중복은 INSERT 전에 가려낸다 — 걸러진 뒤에는 어느 행이 빠졌는지 알 수 없다.
  const clientNameById = new Map(candidates.map((c) => [c.id, c.name]));
  const { skipped, skippedIndexes } = await findDuplicateRows(
    ctx.organizationId,
    rows,
    resolvedClientIds,
    'clientId',
    ['INDIVIDUAL', 'ATTENDANCE'],
    (row, i) => {
      const name =
        clientNameById.get(resolvedClientIds[i] ?? '') ?? row.clientName ?? row.clientNumber ?? '이용자';
      const categoryName = categoryMap.get(row.categoryId)?.name ?? '사업';
      return `${name} · ${categoryName} · ${row.date} ${row.session}회차`;
    },
    ctx.rowOffset ?? 0,
  );

  const records = rows
    .map((row, i) => ({ row, i }))
    .filter(({ i }) => !skippedIndexes.has(i))
    .map(({ row, i }) => ({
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

  // skipDuplicates는 그대로 둔다 — 위 조회와 INSERT 사이에 끼어든 동시 등록의 최후 방어선.
  const added = await insertInChunks(records, true);
  return { ok: true, added, requested: rows.length, skipped };
}

/**
 * 일괄 등록 (단체 PARTNER) — 단체는 name으로 매칭. 없으면 오류.
 * 1행이라도 검증·매칭 실패 시 전체 거부.
 */
export async function bulkCreatePartner(ctx: BulkContext, rows: PartnerRow[]): Promise<BulkCreateResult> {
  assertBulkRowLimit(rows.length, '실적');
  const categoryMap = await loadCategoryMap(ctx.organizationId, rows.map((row) => row.categoryId));

  const partnerNames = Array.from(new Set(rows.map((row) => row.partnerName).filter(Boolean) as string[]));
  const partnerIds = Array.from(new Set(rows.map((row) => row.partnerId).filter(Boolean) as string[]));
  const partners = await prisma.partnerOrganization.findMany({
    where: {
      organizationId: ctx.organizationId,
      OR: [
        ...(partnerNames.length > 0 ? [{ name: { in: partnerNames } }] : []),
        ...(partnerIds.length > 0 ? [{ id: { in: partnerIds } }] : []),
      ],
    },
    select: { id: true, name: true, types: { select: { partnerType: { select: { name: true } } } } },
  });
  const partnerById = new Map(partners.map((p) => [p.id, p]));
  // 이름은 유일하지 않다(동네가 다른 같은 이름의 가게 등) — 같은 이름이 둘 이상일 수 있어 배열로 모은다.
  const partnersByName = new Map<string, typeof partners>();
  for (const p of partners) {
    const list = partnersByName.get(p.name);
    if (list) list.push(p);
    else partnersByName.set(p.name, [p]);
  }

  const errors: RowError[] = [];
  const resolvedPartnerIds: string[] = [];

  rows.forEach((row, i) => {
    const rowNo = rowNoOf(ctx, i);
    const catErr = categoryRowError(categoryMap.get(row.categoryId), ctx, row.date, rowNo);
    if (catErr) { errors.push({ index: i, message: catErr }); resolvedPartnerIds.push(''); return; }

    if (row.partnerId) {
      // 화면에서 고른 경로. 조회가 기관으로 이미 좁혀져 있으므로 맵에 없으면 남의 기관 것이다.
      const byId = partnerById.get(row.partnerId);
      if (!byId) {
        errors.push({ index: i, message: `${rowNo}행: 단체를 찾을 수 없습니다.` });
        resolvedPartnerIds.push('');
        return;
      }
      resolvedPartnerIds.push(byId.id);
      return;
    }

    const matches = partnersByName.get(row.partnerName ?? '') ?? [];
    if (matches.length === 0) {
      errors.push({ index: i, message: `${rowNo}행: 단체 "${row.partnerName}"를 찾을 수 없습니다. 단체 관리에서 먼저 등록하세요.` });
      resolvedPartnerIds.push('');
      return;
    }
    if (matches.length > 1) {
      const types = matches.map((m) => joinPartnerTypeNames(m.types) ?? '유형 없음').join(' / ');
      errors.push({
        index: i,
        message: `${rowNo}행: 단체 "${row.partnerName}"가 ${matches.length}개입니다(${types}). 실적 입력 화면에서 골라 등록해주세요.`,
      });
      resolvedPartnerIds.push('');
      return;
    }
    resolvedPartnerIds.push(matches[0]!.id);
  });

  if (errors.length > 0) return { ok: false, errors };

  const { skipped, skippedIndexes } = await findDuplicateRows(
    ctx.organizationId,
    rows,
    resolvedPartnerIds,
    'partnerId',
    ['PARTNER'],
    (row, i) => {
      const categoryName = categoryMap.get(row.categoryId)?.name ?? '사업';
      const name = row.partnerName ?? partnerById.get(resolvedPartnerIds[i] ?? '')?.name ?? '단체';
      return `${name} · ${categoryName} · ${row.date} ${row.session}회차`;
    },
    ctx.rowOffset ?? 0,
  );

  const records = rows
    .map((row, i) => ({ row, i }))
    .filter(({ i }) => !skippedIndexes.has(i))
    .map(({ row, i }) => ({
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

  // 조회와 INSERT 사이의 동시 등록 대비 — 위에서 이미 대부분 걸러진다.
  const added = await insertInChunks(records, true);
  return { ok: true, added, requested: rows.length, skipped };
}
