import { prisma } from '../lib/prisma.js';
import { generateClientNumber } from '../lib/clientNumber.js';
import { birthDateToISO, normalizePhone } from '../lib/clientMatch.js';
import { isClientInTeamScope, teamScopedClientIds } from './clientScope.js';
import type { Role } from '../middleware/auth.js';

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
export { upsertClientProfile, addClientDisability, removeClientDisability } from './clientProfileService.js';
export type { ClientProfileInput } from './clientProfileService.js';

export async function getClientsList(
  organizationId: string,
  role: Role,
  uid: string,
  teamId: string | null,
  status?: 'active' | 'closed',
  search?: string,
  page?: number,
  limit?: number
) {
  const scopedClientIds = await teamScopedClientIds(organizationId, role, uid, teamId);

  const where = {
    organizationId,
    ...(scopedClientIds !== null ? { id: { in: scopedClientIds } } : {}),
    ...(status ? { status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' as const } },
            { clientNumber: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {}),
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

    return { clients, total, page, limit };
  } else {
    const clients = await prisma.client.findMany({
      where,
      select,
      orderBy,
      take: 10000,
    });
    return clients;
  }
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

  return await prisma.client.findMany({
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
      disabilities: {
        select: { disabilityType: { select: { id: true, name: true } } },
      },
    },
    orderBy: [{ status: 'asc' as const }, { name: 'asc' as const }],
    take: 10000,
  });
}

export async function getClientDetail(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null
) {
  const client = await prisma.client.findUnique({
    where: { id },
    include: {
      profile: {
        include: {
          adminDistrict: { select: { id: true, name: true } },
          incomeBracket: { select: { id: true, name: true } },
        },
      },
      disabilities: {
        include: { disabilityType: { select: { id: true, name: true } } },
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

export async function checkClientDuplicate(
  organizationId: string,
  name: string,
  birthDate?: string | null,
  phone?: string | null
) {
  if (!birthDate || !normalizePhone(phone)) {
    return null;
  }

  const candidates = await prisma.client.findMany({
    where: {
      organizationId,
      name: name.trim(),
      profile: { birthDate: new Date(birthDate) },
    },
    select: {
      id: true,
      clientNumber: true,
      name: true,
      status: true,
      profile: { select: { birthDate: true, phone: true } },
    },
  });

  const normalizedTarget = normalizePhone(phone);
  const match = candidates.find((c) => normalizePhone(c.profile?.phone ?? null) === normalizedTarget);
  if (!match) {
    return null;
  }

  return {
    id: match.id,
    clientNumber: match.clientNumber,
    name: match.name,
    status: match.status,
    birthDate: birthDateToISO(match.profile?.birthDate ?? null),
    phone: match.profile?.phone ?? null,
  };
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
  const existing = await prisma.client.findUnique({ where: { id } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, existing.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  return await prisma.client.update({ where: { id }, data: { name } });
}

export async function deleteClientSingle(organizationId: string, id: string) {
  const existing = await prisma.client.findUnique({ where: { id } });
  if (!existing || existing.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  const [performanceCount, counselingCount] = await Promise.all([
    prisma.performanceRecord.count({ where: { clientId: id } }),
    prisma.counselingRecord.count({ where: { clientId: id } }),
  ]);
  if (performanceCount > 0 || counselingCount > 0) {
    throw Object.assign(new Error('실적 또는 상담 기록이 있어 삭제할 수 없습니다.'), {
      status: 409,
      performanceCount,
      counselingCount,
    });
  }

  await prisma.client.delete({ where: { id } });
}

export async function closeClient(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  closureReason: string
) {
  const existing = await prisma.client.findUnique({ where: { id } });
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
      where: { id },
      data: {
        status: 'closed',
        closedAt: new Date(),
        closureReason,
      },
    }),
  ]);
  return updated;
}

export async function reactivateClient(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null
) {
  const existing = await prisma.client.findUnique({ where: { id } });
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
      where: { id },
      data: {
        status: 'active',
        closedAt: null,
        closureReason: null,
      },
    }),
  ]);
  return updated;
}
