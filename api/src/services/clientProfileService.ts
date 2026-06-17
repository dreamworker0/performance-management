import { prisma } from '../lib/prisma.js';
import { Prisma } from '@prisma/client';
import { normalizeExtraValues, type ClientExtraFieldDef } from './clientShared.js';
import { isClientInTeamScope } from './clientScope.js';
import type { Role } from '../middleware/auth.js';

export interface ClientProfileInput {
  name?: string;
  birthDate?: string | Date | null;
  adminDistrictName?: string | null;
  incomeBracketId?: string | null;
  extraValues?: Record<string, string | number | null> | null;
  [key: string]: unknown;
}

export async function upsertClientProfile(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  data: ClientProfileInput
) {
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client || client.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, client.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  let normalizedExtra: Record<string, string | number> | null | undefined = undefined;
  if (data.extraValues !== undefined) {
    if (data.extraValues === null) {
      normalizedExtra = null;
    } else {
      const org = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { clientExtraFieldsDef: true },
      });
      const defs = (org?.clientExtraFieldsDef as ClientExtraFieldDef[] | null | undefined) ?? null;
      normalizedExtra = normalizeExtraValues(data.extraValues, defs);
    }
  }

  let resolvedDistrictId: string | null | undefined = undefined;
  if (data.adminDistrictName !== undefined) {
    const name = (data.adminDistrictName ?? '').trim();
    if (!name) {
      resolvedDistrictId = null;
    } else {
      const existing = await prisma.adminDistrict.findFirst({
        where: { organizationId, name },
        select: { id: true },
      });
      resolvedDistrictId = existing
        ? existing.id
        : (
            await prisma.adminDistrict.create({
              data: { organizationId, name },
              select: { id: true },
            })
          ).id;
    }
  }

  const { adminDistrictName: _unused, ...dataWithoutDistrictName } = data;
  void _unused;
  const profileData = {
    ...dataWithoutDistrictName,
    ...(data.birthDate !== undefined && {
      birthDate: data.birthDate
        ? (typeof data.birthDate === 'string' ? new Date(data.birthDate) : (data.birthDate as Date))
        : null
    }),
    ...(normalizedExtra !== undefined && { extraValues: normalizedExtra }),
    ...(resolvedDistrictId !== undefined && { adminDistrictId: resolvedDistrictId }),
  };

  return await prisma.clientProfile.upsert({
    where: { clientId: id },
    update: profileData as Prisma.ClientProfileUpdateInput,
    create: ({ clientId: id, ...profileData } as unknown) as Prisma.ClientProfileCreateInput,
    include: {
      adminDistrict: { select: { id: true, name: true } },
      incomeBracket: { select: { id: true, name: true } },
    },
  });
}

export async function addClientDisability(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  disabilityTypeId: string
) {
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client || client.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }

  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, client.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  const type = await prisma.disabilityType.findUnique({ where: { id: disabilityTypeId } });
  if (!type || type.organizationId !== organizationId) {
    throw Object.assign(new Error('장애유형을 찾을 수 없습니다.'), { status: 404 });
  }

  await prisma.clientDisability.create({
    data: { clientId: id, disabilityTypeId },
  });

  await prisma.clientProfile.upsert({
    where: { clientId: id },
    update: { hasDisability: true },
    create: { clientId: id, hasDisability: true },
  });
}

export async function removeClientDisability(
  organizationId: string,
  id: string,
  role: Role,
  uid: string,
  teamId: string | null,
  disabilityTypeId: string
) {
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client || client.organizationId !== organizationId) {
    throw Object.assign(new Error('이용자를 찾을 수 없습니다.'), { status: 404 });
  }
  if (!(await isClientInTeamScope(organizationId, role, uid, teamId, client.id))) {
    throw Object.assign(new Error('담당 팀 사업의 이용자가 아닙니다.'), { status: 403 });
  }

  await prisma.clientDisability.delete({
    where: { clientId_disabilityTypeId: { clientId: id, disabilityTypeId } },
  });

  const remaining = await prisma.clientDisability.count({ where: { clientId: id } });
  if (remaining === 0) {
    await prisma.clientProfile.updateMany({
      where: { clientId: id },
      data: { hasDisability: false },
    });
  }
}
