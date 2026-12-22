import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { compactSearchTerm, findSpacelessPartnerIds } from '../lib/spacelessSearch.js';

/**
 * 단체(협력기관) 도메인 서비스.
 *
 * 라우트(routes/partners.ts)는 게이트·파싱·호출·응답만 하고 DB 접근은 여기 모인다.
 * 3차 라운드 W4에서 옮겼고 쿼리는 무변경이다.
 *
 * 404는 { status, message } 로 throw한다 — errorHandler 의 4xx 분기가 옮기기 전
 * res.status(404).json({ error }) 과 같은 응답을 만든다. Prisma P2002·P2003 은
 * 그대로 올려보내 라우트가 409 문구를 붙인다(단체별 문구가 달라서다).
 *
 * organizationId 는 모든 쿼리의 첫 조건이다 — clientService·performanceRecordService 와
 * 같이 호출자가 명시 전달하는 형태를 따른다(절대 규칙 1).
 */

// 단체 표시에는 유형 이름이 늘 따라붙는다. 유형은 여러 개다(2026-10-10~).
// partnerType(레거시 단일 유형)도 함께 읽는다 — 옛 화면과의 호환 응답에 쓴다.
export const withTypes = {
  partnerType: { select: { id: true, name: true } },
  types: { select: { partnerType: { select: { id: true, name: true } } } },
} as const;

type PartnerWithTypes = Prisma.PartnerOrganizationGetPayload<{ include: typeof withTypes }>;
type TypeRef = { id: string; name: string };

/**
 * 응답 모양으로 편다.
 *
 * - `partnerTypes` — 정본. 이름순.
 * - `partnerType` — 옛 화면 호환(첫 유형). Hosting과 Cloud Run은 따로 배포돼 한동안 옛 화면이
 *   새 API를 부른다. 그 화면은 `partnerType.name`을 읽으므로 비워 두면 깨진다.
 */
export function toPartnerResponse(p: PartnerWithTypes) {
  const { types, ...rest } = p;
  const partnerTypes: TypeRef[] = types
    .map((t) => t.partnerType)
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  return { ...rest, partnerTypes, partnerType: rest.partnerType ?? partnerTypes[0] ?? null };
}

export async function listPartners(
  organizationId: string,
  opts: { isActive?: string; search?: string },
) {
  // 이름은 띄어쓰기와 상관없이 찾는다 — 공백을 지운 값으로 id를 먼저 찾는다.
  const compactSearch = compactSearchTerm(opts.search);
  const searchIds = compactSearch ? await findSpacelessPartnerIds(organizationId, compactSearch) : null;
  return prisma.partnerOrganization.findMany({
    where: {
      organizationId,
      ...(opts.isActive === 'true' ? { isActive: true } : {}),
      ...(opts.isActive === 'false' ? { isActive: false } : {}),
      ...(searchIds !== null ? { id: { in: searchIds } } : {}),
    },
    include: withTypes,
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  }).then((rows) => rows.map(toPartnerResponse));
}

export async function getPartner(organizationId: string, id: string) {
  const partner = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
    include: withTypes,
  });
  if (!partner || partner.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }
  return toPartnerResponse(partner);
}

/**
 * 요청의 유형 id 목록을 정한다. 새 화면은 `partnerTypeIds`, 옛 화면은 `partnerTypeId` 하나를 보낸다.
 * 둘 다 없으면 undefined(= 유형을 건드리지 않음). 중복 id는 걸러낸다(연결 테이블 PK 충돌 방지).
 */
function resolveTypeIds(data: { partnerTypeIds?: string[]; partnerTypeId?: string }): string[] | undefined {
  const ids = data.partnerTypeIds ?? (data.partnerTypeId ? [data.partnerTypeId] : undefined);
  return ids ? Array.from(new Set(ids)) : undefined;
}

/** 단체유형이 전부 같은 기관 것인지 확인한다. 교차 기관 참조를 막는 유일한 지점이다. */
async function assertPartnerTypes(organizationId: string, partnerTypeIds: string[]) {
  if (partnerTypeIds.length === 0) {
    throw { status: 400, message: '단체유형을 하나 이상 골라주세요.' };
  }
  const found = await prisma.partnerType.findMany({
    where: { organizationId, id: { in: partnerTypeIds } },
    select: { id: true },
  });
  if (found.length !== partnerTypeIds.length) {
    throw { status: 404, message: '단체유형을 찾을 수 없습니다.' };
  }
}

/**
 * 같은 이름·같은 유형의 단체가 이미 있으면 409.
 *
 * 이름 UNIQUE는 유형이 여러 개가 되면서 지웠다. 이름만 같은 것은 막지 않는다 — 동네가 다른
 * 같은 이름의 가게가 실제로 있다. 겹치는 유형까지 같으면 같은 단체를 두 번 적은 것으로 본다.
 */
async function assertNoDuplicate(
  organizationId: string,
  name: string,
  partnerTypeIds: string[],
  excludeId?: string,
) {
  const dup = await prisma.partnerOrganization.findFirst({
    where: {
      organizationId,
      name,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      types: { some: { partnerTypeId: { in: partnerTypeIds } } },
    },
    select: { id: true },
  });
  if (dup) {
    throw { status: 409, message: '같은 이름·같은 유형의 단체가 이미 있습니다. 기존 단체에 유형을 추가하세요.' };
  }
}

export async function createPartner(
  organizationId: string,
  data: {
    name: string;
    partnerTypeIds?: string[];
    partnerTypeId?: string;
    contactName?: string | null;
    phone?: string | null;
    isActive: boolean;
  },
) {
  const typeIds = resolveTypeIds(data) ?? [];
  await assertPartnerTypes(organizationId, typeIds);
  await assertNoDuplicate(organizationId, data.name, typeIds);

  const id = await prisma.$transaction(async (tx) => {
    const created = await tx.partnerOrganization.create({
      data: {
        organizationId,
        name: data.name,
        contactName: data.contactName,
        phone: data.phone,
        isActive: data.isActive,
        // 레거시 컬럼에 첫 유형을 비춰 적는다 — 옛 코드로 되돌려도 깨지지 않게.
        partnerTypeId: typeIds[0],
      },
      select: { id: true },
    });
    await tx.partnerOrganizationType.createMany({
      data: typeIds.map((partnerTypeId) => ({ organizationId, partnerId: created.id, partnerTypeId })),
    });
    return created.id;
  });
  return getPartner(organizationId, id);
}

// 이 스키마만 서비스에 둔다. 옮기기 전 PATCH 는 **404 확인 뒤에** 본문을 파싱했다.
// 라우트에서 먼저 파싱하면 "없는 id + 잘못된 본문" 요청의 응답이 404에서 400으로 바뀐다.
// 상태 코드를 바꾸지 않는 것이 이 리팩토링의 조건이라 원래 순서를 그대로 지킨다.
const PartnerUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  partnerTypeIds: z.array(z.string().min(1)).min(1).max(30).optional(),
  // 옛 화면 호환 — 유형 하나만 보낸다.
  partnerTypeId: z.string().optional(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function updatePartner(organizationId: string, id: string, rawBody: unknown) {
  const existing = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
    include: { types: { select: { partnerTypeId: true } } },
  });
  if (!existing || existing.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }

  const { partnerTypeIds, partnerTypeId, ...fields } = PartnerUpdateSchema.parse(rawBody);
  const typeIds = resolveTypeIds({ partnerTypeIds, partnerTypeId });

  if (typeIds) await assertPartnerTypes(organizationId, typeIds);
  if (typeIds || fields.name !== undefined) {
    await assertNoDuplicate(
      organizationId,
      fields.name ?? existing.name,
      typeIds ?? existing.types.map((t) => t.partnerTypeId),
      id,
    );
  }

  await prisma.$transaction(async (tx) => {
    if (typeIds) {
      await tx.partnerOrganizationType.deleteMany({
        where: { organizationId, partnerId: id, partnerTypeId: { notIn: typeIds } },
      });
      await tx.partnerOrganizationType.createMany({
        data: typeIds.map((t) => ({ organizationId, partnerId: id, partnerTypeId: t })),
        skipDuplicates: true,
      });
    }
    await tx.partnerOrganization.update({
      where: { id, organizationId },
      data: { ...fields, ...(typeIds ? { partnerTypeId: typeIds[0] } : {}) },
    });
  });
  return getPartner(organizationId, id);
}

export async function deletePartner(organizationId: string, id: string) {
  const existing = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
  });
  if (!existing || existing.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }

  await prisma.partnerOrganization.delete({ where: { id, organizationId } });
}
