import { z } from 'zod';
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

// 단체 표시에는 유형 이름이 늘 따라붙는다.
const withType = { partnerType: { select: { id: true, name: true } } } as const;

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
    include: withType,
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
  });
}

export async function getPartner(organizationId: string, id: string) {
  const partner = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
    include: withType,
  });
  if (!partner || partner.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }
  return partner;
}

/** 단체유형이 같은 기관 것인지 확인한다. 교차 기관 참조를 막는 유일한 지점이다. */
async function assertPartnerType(organizationId: string, partnerTypeId: string) {
  const type = await prisma.partnerType.findFirst({
    where: { id: partnerTypeId, organizationId },
  });
  if (!type || type.organizationId !== organizationId) {
    throw { status: 404, message: '단체유형을 찾을 수 없습니다.' };
  }
}

export async function createPartner(
  organizationId: string,
  data: {
    name: string;
    partnerTypeId: string;
    contactName?: string | null;
    phone?: string | null;
    isActive: boolean;
  },
) {
  await assertPartnerType(organizationId, data.partnerTypeId);

  return prisma.partnerOrganization.create({
    data: { ...data, organizationId },
    include: withType,
  });
}

// 이 스키마만 서비스에 둔다. 옮기기 전 PATCH 는 **404 확인 뒤에** 본문을 파싱했다.
// 라우트에서 먼저 파싱하면 "없는 id + 잘못된 본문" 요청의 응답이 404에서 400으로 바뀐다.
// 상태 코드를 바꾸지 않는 것이 이 리팩토링의 조건이라 원래 순서를 그대로 지킨다.
const PartnerUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  partnerTypeId: z.string().optional(),
  contactName: z.string().trim().max(50).nullable().optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function updatePartner(organizationId: string, id: string, rawBody: unknown) {
  const existing = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
  });
  if (!existing || existing.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }

  const data = PartnerUpdateSchema.parse(rawBody);

  if (data.partnerTypeId) {
    await assertPartnerType(organizationId, data.partnerTypeId);
  }

  return prisma.partnerOrganization.update({
    where: { id },
    data,
    include: withType,
  });
}

export async function deletePartner(organizationId: string, id: string) {
  const existing = await prisma.partnerOrganization.findFirst({
    where: { id, organizationId },
  });
  if (!existing || existing.organizationId !== organizationId) {
    throw { status: 404, message: '단체를 찾을 수 없습니다.' };
  }

  await prisma.partnerOrganization.delete({ where: { id } });
}
