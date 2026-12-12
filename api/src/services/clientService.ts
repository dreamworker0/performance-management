import { prisma } from '../lib/prisma.js';
import { compactSearchTerm, findSpacelessClientIds } from '../lib/spacelessSearch.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import { phoneSearchCondition } from '../lib/phoneSearchIndex.js';
import { birthDateToISO, nameKey, normalizePhone, parseBirthDate } from '../lib/clientMatch.js';
import { isClientInTeamScope, teamScopedClientIds } from './clientScope.js';
import { ageBandToBirthDateRange, AGE_FILTER_NONE, type AgeBand, type ClientAgeFilter } from '../lib/ageBand.js';
import type { Role } from '../middleware/auth.js';
import { maskPhone, maskProfilePhones, canSeeFullContact } from '../lib/mask.js';

// ── 공개 API 호환 유지 (routes/clients.ts·테스트는 clientService에서 import) ──
// 이용자 도메인을 책임별 모듈로 분리하면서, 기존 import 경로를 깨지 않도록
// 여기서 배럴 re-export 한다. 신규 코드는 각 모듈에서 직접 import 권장.
export { normalizeExtraValues } from './clientShared.js';
export type { ClientExtraFieldDef } from './clientShared.js';
export { previewBulkClients, bulkUpsertClients } from './clientBulkService.js';
export type {
  ClientBulkRow,
  ClientPreviewRow,
  BulkPreviewResult,
  BulkUpsertResult,
} from './clientBulkService.js';
export { upsertClientProfile } from './clientProfileService.js';
export type { ClientProfileInput } from './clientProfileService.js';

// 목록 화면의 항목별 필터. 프로필에 걸리는 조건이라 profile.is로 묶어 AND로 누적한다.
// 주소·연락처는 암호문 저장(lib/pii.ts)이라 필터 대상이 될 수 없다.
export interface ClientListFilters {
  adminDistrictId?: string;
  incomeBracketId?: string;
  gender?: 'male' | 'female' | 'other';
  /**
   * 연령대. 나이를 SQL 에서 계산하지 않고 **생년월일 범위**로 바꿔 건다 —
   * 인덱스를 쓸 수 있고, 무엇보다 DB 가 걸러야 페이지네이션의 total 과 페이지 수가 맞는다.
   * 구간 정본은 shared/ageBand.ts (화면 라벨과 같은 곳을 본다).
   */
  ageBand?: ClientAgeFilter;
}

export async function getClientsList(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  status?: 'active' | 'closed',
  search?: string,
  page?: number,
  limit?: number,
  filters?: ClientListFilters
) {
  const scopedClientIds = await teamScopedClientIds(organizationId, role, uid, teamId);
  const compactSearch = compactSearchTerm(search);
  const nameIds = compactSearch ? await findSpacelessClientIds(organizationId, compactSearch) : null;
  // 숫자만 친 검색어는 연락처(뒷자리 4개·전체 번호)로도 찾는다 — 암호문 대신 검색 표식으로 비교한다.
  const phoneIds = await findClientIdsByPhone(organizationId, search);
  const searchIds = nameIds === null ? null : [...new Set([...nameIds, ...phoneIds])];

  // 연령대는 생년월일 범위로 바꾼다. 범위 조건이라 생년월일이 없는 이용자는
  // 자연히 빠진다 — 나이를 모르는 사람을 특정 연령대에 넣을 수는 없다.
  // 그래서 "생년월일 없음"(AGE_FILTER_NONE)은 범위가 아니라 null 조건으로 따로 건다.
  // 나이 칸이 하나라 두 값이 함께 올 수는 없다(lib/ageBand.ts 주석).
  const wantsMissingBirthDate = filters?.ageBand === AGE_FILTER_NONE;
  const birthDateRange =
    filters?.ageBand && !wantsMissingBirthDate
      ? ageBandToBirthDateRange(filters.ageBand as AgeBand)
      : null;

  const profileWhere = {
    ...(filters?.adminDistrictId ? { adminDistrictId: filters.adminDistrictId } : {}),
    ...(filters?.incomeBracketId ? { incomeBracketId: filters.incomeBracketId } : {}),
    ...(filters?.gender ? { gender: filters.gender } : {}),
    ...(birthDateRange
      ? {
          birthDate: {
            lte: birthDateRange.lte,
            ...(birthDateRange.gt ? { gt: birthDateRange.gt } : {}),
          },
        }
      : {}),
  };

  const where = {
    organizationId,
    ...(scopedClientIds !== null ? { id: { in: scopedClientIds } } : {}),
    ...(status ? { status } : {}),
    ...(Object.keys(profileWhere).length > 0 ? { profile: { is: profileWhere } } : {}),
    // 프로필 행이 아예 없는 이용자도 "생년월일 없음"이다. 아래 검색이 OR를 쓰므로
    // 여기서 OR를 또 쓰면 서로 지운다 — AND 안에 넣는다.
    ...(wantsMissingBirthDate
      ? { AND: [{ OR: [{ profile: { is: null } }, { profile: { birthDate: null } }] }] }
      : {}),
    // 이름·이용자번호는 띄어쓰기와 상관없이 찾는다 — 공백을 지운 값으로 id를 먼저 찾는다.
    // 위 스코프가 이미 id 키를 쓰므로 OR 안에 넣어 서로 덮어쓰지 않게 한다.
    ...(searchIds !== null ? { OR: [{ id: { in: searchIds } }] } : {}),
  };

  const select = {
    id: true,
    clientNumber: true,
    name: true,
    status: true,
    closedAt: true,
    createdAt: true,
    profile: {
      select: {
        gender: true,
        birthDate: true,
        phone: true,
        adminDistrict: { select: { id: true, name: true } },
        incomeBracket: { select: { id: true, name: true } },
      },
    },
  };

  const orderBy = [{ status: 'asc' as const }, { name: 'asc' as const }];

  if (page !== undefined && limit !== undefined && !isNaN(page) && !isNaN(limit)) {
    const skip = (page - 1) * limit;
    const take = limit;

    const [clients, total] = await Promise.all([
      prisma.client.findMany({
        where,
        select,
        orderBy,
        skip,
        take,
      }),
      prisma.client.count({ where }),
    ]);

    return { clients: maskProfilePhones(clients, role), total, page, limit };
  } else {
    // 페이지 없는 경로는 옛 PWA 캐시를 위한 방어선이다 — 화면은 모두 페이지(검색·목록)나
    // roster-lite(명단 맞춤)로 옮겼다. 예전에는 최대 1만 건을 가져와 연락처를 전부 복호화했다.
    const clients = await prisma.client.findMany({
      where,
      select,
      orderBy,
      take: search ? UNPAGED_SEARCH_MAX : UNPAGED_LIST_MAX,
    });
    return maskProfilePhones(clients, role);
  }
}

/** 연락처 검색 — 검색어가 번호처럼 보일 때만 찾고, 아니면 빈 배열. */
async function findClientIdsByPhone(organizationId: string, search: string | undefined): Promise<string[]> {
  const condition = phoneSearchCondition(search);
  if (!condition) return [];
  const rows = await prisma.clientProfile.findMany({
    where: { ...condition, client: { organizationId } },
    select: { clientId: true },
  });
  return rows.map((r) => r.clientId);
}

/** 페이지 없이 부를 때의 상한. 자동완성은 20건이면 되므로 검색은 더 좁힌다. */
export const UNPAGED_LIST_MAX = 1000;
export const UNPAGED_SEARCH_MAX = 50;

/** 명단 맞춤용 목록 상한. 넘으면 truncated 로 알린다. */
export const ROSTER_LITE_MAX = 5000;

/**
 * 명단 일괄 등록(붙여넣은 이름·번호 맞추기)용 가벼운 목록.
 * 맞추는 데 필요한 칸(이름·이용자번호·생년월일)과 표시용 성별·행정동만 담는다 — 연락처·주소를 select 하지 않으므로
 * 복호화도 일어나지 않는다. 담당 범위(teamScopedClientIds)는 공용 목록과 같게 적용한다.
 */
export async function getClientsRosterLite(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  status?: 'active' | 'closed',
) {
  const scopedClientIds = await teamScopedClientIds(organizationId, role, uid, teamId);
  const where = {
    organizationId,
    ...(scopedClientIds !== null ? { id: { in: scopedClientIds } } : {}),
    ...(status ? { status } : {}),
  };
  const [clients, total] = await Promise.all([
    prisma.client.findMany({
      where,
      // 성별·행정동은 기관의 "검색 결과 표시 항목"을 보여주려고 담는다 — 둘 다 암호화 칸이 아니다.
      select: {
        id: true,
        name: true,
        clientNumber: true,
        profile: { select: { birthDate: true, gender: true, adminDistrict: { select: { name: true } } } },
      },
      orderBy: { name: 'asc' },
      take: ROSTER_LITE_MAX,
    }),
    prisma.client.count({ where }),
  ]);
  return { clients, total, truncated: total > ROSTER_LITE_MAX };
}

export async function exportClients(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  status?: 'active' | 'closed'
) {
  const scopedClientIds = await teamScopedClientIds(organizationId, role, uid, teamId);

  const where = {
    organizationId,
    ...(scopedClientIds !== null ? { id: { in: scopedClientIds } } : {}),
    ...(status ? { status } : {}),
  };

  // 최대 1만 건이 한 번에 나가는 경로 — 관리자가 아니면 연락처를 가린다. 이 파일을 쓰는
  // "현재 데이터 포함" 일괄 업로드는 관리자 전용이라 원문이 필요한 쪽은 그대로 받는다.
  const rows = await prisma.client.findMany({
    where,
    select: {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      profile: {
        select: {
          gender: true,
          birthDate: true,
          phone: true,
          address: true,
          note: true,
          extraValues: true,
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [{ status: 'asc' as const }, { name: 'asc' as const }],
    take: 10000,
  });
  return maskProfilePhones(rows, role);
}

export async function getClientDetail(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null
) {
  const client = await prisma.client.findFirst({
    where: { id, organizationId },
    include: {
      profile: {
        include: {
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
      statusChanges: {
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, name: true } } },
      },
    },
  });

  if (!client || client.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, client.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  return client;
}

export interface ClientDuplicateMatch {
  id: string;
  clientNumber: string | null;
  name: string;
  status: string;
  birthDate: string | null;
  phone: string | null;
  /** 연락처까지 같은가. 같은 사람일 가능성이 훨씬 높다는 신호로 화면에서 강조한다. */
  phoneMatches: boolean;
}

/**
 * 이용자 중복 후보 찾기 — **이름 + 생년월일**이 기준이다.
 *
 * 2026-09-06 현장 제보: "이름이 동일해도 저장이 되서 중복인원이 너무 많이 등록되는
 * 상황". 원래는 생년월일과 연락처가 **둘 다** 있고 연락처까지 일치해야만 걸렸다.
 * 복지관 이용자는 연락처가 없는 경우(아동·시설 거주 등)가 흔해서 사실상 거의 걸리지
 * 않았다.
 *
 * 이름만으로는 여전히 판정하지 않는다 — lib/clientMatch.ts 주석이 적어 둔 그대로
 * "동명이인 위험이 너무 크기 때문"이고, 생년월일이 그 위험을 실용적인 수준까지 줄인다.
 *
 * 후보를 **전부** 돌려준다. 이미 중복이 쌓인 기관에서는 같은 이름·생년월일이 둘 이상인
 * 경우가 있고, 그때 하나만 보여주면 나머지가 있다는 사실이 가려진다.
 */
export async function checkClientDuplicate(
  organizationId: string,
  name: string,
  birthDate?: string | null,
  phone?: string | null,
  /** 응답의 후보 연락처를 가릴지 정한다. 일치 여부(phoneMatches)는 원문으로 판단한다. */
  role: Role = 'employee',
  /** 팀장·강사의 담당 범위 계산용. 없으면 범위를 보지 않는다(기존 호출부 호환). */
  actor?: { uid: string; teamId: string | null },
): Promise<ClientDuplicateMatch[]> {
  if (!birthDate) return [];

  // 이름은 DB 조건에 넣지 않는다. `name = '한영숙'`은 같은 이름이 조합형(NFD)으로
  // 저장돼 있거나 사이 공백·제로폭 문자가 섞여 있으면 놓친다 — 중복 정리 화면이
  // 눈앞의 중복을 못 찾던 것과 같은 이유다(2026-09-18). 생년월일로 좁힌 뒤
  // 이름은 중복 정리와 **같은 규칙**(nameKey)으로 맞춘다.
  //
  // 같은 생년월일을 가진 이용자는 기관 규모에서 많아야 십수 명이라 한 번에 읽어도 된다.
  const candidates = await prisma.client.findMany({
    where: {
      organizationId,
      profile: { birthDate: parseBirthDate(birthDate) },
    },
    select: {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      profile: { select: { birthDate: true, phone: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const targetName = nameKey(name);
  const normalizedTarget = normalizePhone(phone);
  const matches = candidates.filter((c) => nameKey(c.name) === targetName);

  // 후보 자체는 담당 범위로 거르지 않는다 — 목적이 "기관 어디에든 같은 사람이 있는가"라서,
  // 거르면 다른 팀 이용자를 또 등록해 중복이 쌓인다. 대신 팀장·강사에게 범위 밖 후보는
  // 이름·이용자번호·상태와 연락처 일치 여부만 주고 연락처는 비운다(2026-10-17 권한 감사 #11).
  const scoped = actor && matches.length > 0
    ? await teamScopedClientIds(organizationId, role, actor.uid, actor.teamId)
    : null;
  const inScope = scoped === null ? null : new Set(scoped);

  return matches.map((c) => ({
    id: c.id,
    clientNumber: c.clientNumber,
    name: c.name,
    status: c.status,
    birthDate: birthDateToISO(c.profile?.birthDate ?? null),
    phone:
      inScope && !inScope.has(c.id)
        ? null
        : canSeeFullContact(role) ? c.profile?.phone ?? null : maskPhone(c.profile?.phone ?? null),
    phoneMatches:
      normalizedTarget !== null &&
      normalizePhone(c.profile?.phone ?? null) === normalizedTarget,
  }));
}

export async function createClientSingle(
  organizationId: string,
  name: string,
  clientNumberInput?: string
) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { clientNumberPolicy: true },
  });
  const policy = org?.clientNumberPolicy ?? 'AUTO';

  let clientNumber: string;
  if (policy === 'MANUAL') {
    if (!clientNumberInput) {
      throw Object.assign(new Error('이용자번호를 입력해주세요. (기관 정책: 수동 입력)'), { status: 400 });
    }
    clientNumber = clientNumberInput;
  } else if (policy === 'HYBRID') {
    clientNumber = clientNumberInput ?? (await generateClientNumber(organizationId));
  } else {
    clientNumber = await generateClientNumber(organizationId);
  }

  return await prisma.client.create({
    data: {
      organizationId,
      clientNumber,
      name,
      profile: { create: {} },
    },
    include: { profile: true },
  });
}

export async function updateClientName(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  name: string
) {
  const existing = await prisma.client.findFirst({ where: { id, organizationId } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, existing.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  return await prisma.client.update({ where: { id, organizationId }, data: { name } });
}

export async function deleteClientSingle(organizationId: string, id: string) {
  const existing = await prisma.client.findFirst({ where: { id, organizationId } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  // 살아 있는 실적·상담이 있으면 삭제를 막는다.
  // (performanceRecord는 soft delete 모델이라 count에 deletedAt: null이 자동 주입된다 — 활성분만 센다)
  const [performanceCount, counselingCount] = await Promise.all([
    prisma.performanceRecord.count({ where: { organizationId, clientId: id } }),
    prisma.counselingRecord.count({ where: { organizationId, clientId: id } }),
  ]);
  if (performanceCount > 0 || counselingCount > 0) {
    throw Object.assign(new Error('실적 또는 상담 기록이 있어 삭제할 수 없습니다.'), {
      status: 409,
      performanceCount,
      counselingCount,
    });
  }

  // soft delete된 실적은 위 count에 잡히지 않지만 행은 남아 있어, 복합 테넌트 FK
  // (performance_records_organizationId_clientId_fkey, onDelete: NoAction)가 이용자 삭제를 막는다.
  // 이용자 행 자체를 하드 삭제하는 자리라 남겨도 감사 가치가 없으므로 같은 트랜잭션에서 함께 정리한다.
  // deleteMany는 soft delete 읽기 확장 대상이 아니므로 삭제분까지 실제로 지워진다.
  await prisma.$transaction([
    prisma.performanceRecord.deleteMany({ where: { organizationId, clientId: id } }),
    prisma.client.delete({ where: { id, organizationId } }),
  ]);
}

export async function closeClient(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  closureReason: string
) {
  const existing = await prisma.client.findFirst({ where: { id, organizationId } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, existing.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }
  if (existing.status === 'closed') {
    throw Object.assign(new Error('이미 종결된 이용자입니다.'), { status: 409 });
  }

  const [, updated] = await prisma.$transaction([
    prisma.clientStatusChange.create({
      data: {
        clientId: id,
        organizationId,
        action: 'close',
        reason: closureReason,
        userId: uid,
      },
    }),
    prisma.client.update({
      where: { id, organizationId },
      data: {
        status: 'closed',
        closedAt: new Date(),
        closureReason,
      },
    }),
  ]);
  return updated;
}

// ── 일괄 종결·삭제 ───────────────────────────────────────────────
// 단건 처리를 그대로 돌려 쓴다. 이용자마다 막히는 사유가 다르므로(이미 종결,
// 실적 보유, 팀 스코프 밖) 하나가 실패해도 나머지는 진행하고 건별 결과를 돌려준다.
export interface BulkActionResult {
  ok: string[];
  failed: { id: string; error: string }[];
}

function toFailure(id: string, err: unknown): { id: string; error: string } {
  return { id, error: err instanceof Error ? err.message : '처리하지 못했습니다.' };
}

export async function bulkCloseClients(
  organizationId: string,
  ids: string[],
  role: Role,
  uid: string,
  teamId: string | null,
  closureReason: string
): Promise<BulkActionResult> {
  const result: BulkActionResult = { ok: [], failed: [] };
  // 순차 처리 — 동시에 던지면 커넥션 풀을 밀어내고, 부분 실패 원인도 뒤섞인다.
  for (const id of ids) {
    try {
      await closeClient(organizationId, id, role, uid, teamId, closureReason);
      result.ok.push(id);
    } catch (err) {
      result.failed.push(toFailure(id, err));
    }
  }
  return result;
}

export async function bulkDeleteClients(
  organizationId: string,
  ids: string[]
): Promise<BulkActionResult> {
  const result: BulkActionResult = { ok: [], failed: [] };
  for (const id of ids) {
    try {
      await deleteClientSingle(organizationId, id);
      result.ok.push(id);
    } catch (err) {
      result.failed.push(toFailure(id, err));
    }
  }
  return result;
}

export async function reactivateClient(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null
) {
  const existing = await prisma.client.findFirst({ where: { id, organizationId } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, existing.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  const [, updated] = await prisma.$transaction([
    prisma.clientStatusChange.create({
      data: {
        clientId: id,
        organizationId,
        action: 'reactivate',
        userId: uid,
      },
    }),
    prisma.client.update({
      where: { id, organizationId },
      data: {
        status: 'active',
        closedAt: null,
        closureReason: null,
      },
    }),
  ]);
  return updated;
}
