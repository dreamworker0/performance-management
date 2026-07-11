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

/**
 * 프로필이 참조하는 마스터(행정동·소득분위)가 이 이용자의 기관 소속인지 검증한다.
 * 타 기관 adminDistrictId/incomeBracketId를 지정해 저장하는 교차 기관 참조를 차단.
 * null/undefined는 해제로 보고 통과.
 */
async function assertMasterInOrg(
  kind: 'adminDistrict' | 'incomeBracket',
  idVal: unknown,
  organizationId: string,
) {
  if (idVal === null || idVal === undefined) return;
  if (typeof idVal !== 'string') {
    throw Object.assign(new Error('잘못된 값입니다.'), { status: 400 });
  }
  const found =
    kind === 'adminDistrict'
      ? await prisma.adminDistrict.findFirst({ where: { id: idVal, organizationId }, select: { id: true } })
      : await prisma.incomeBracket.findFirst({ where: { id: idVal, organizationId }, select: { id: true } });
  if (!found) {
    throw Object.assign(new Error('선택한 항목을 찾을 수 없습니다.'), { status: 404 });
  }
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

  // 참조 마스터 org 검증 — 타 기관 소득분위/행정동 지정 차단.
  await assertMasterInOrg('incomeBracket', data.incomeBracketId, organizationId);
  // adminDistrictName으로 해소한 경우(resolvedDistrictId)는 이미 org-scoped라 안전.
  // 이름 없이 adminDistrictId를 직접 전달한 경우만 검증한다.
  if (resolvedDistrictId === undefined) {
    await assertMasterInOrg('adminDistrict', (data as Record<string, unknown>).adminDistrictId, organizationId);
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
