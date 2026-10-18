import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

/**
 * 권한 관리 서비스 — 직원 개인 페이지 권한, 기관 직책 기본값, 핸드폰 표시 설정.
 *
 * 라우트(routes/usersPermissionRoutes.ts)는 게이트·파싱·호출·응답만 하고 DB 접근은
 * 여기 모인다. 3차 라운드 W4에서 옮겼고 쿼리·판정은 무변경이다.
 *
 * 400·404는 { status, message } 로 throw한다 — errorHandler 의 4xx 분기가 옮기기 전
 * res.status(...).json({ error }) 과 같은 응답을 만든다.
 *
 * organizationId 는 모든 쿼리의 조건이다(절대 규칙 1).
 */

export async function updatePagePermissions(
  organizationId: string | null,
  id: string,
  permissions: Record<string, string> | null,
) {
  // 대상 사용자 조회
  // organizationId 가 null(무소속 행위자)이면 IS NULL 로 걸린다 — 아래 비교와 같은 의미.
  const target = await prisma.user.findFirst({
    where: { id, organizationId },
    select: { id: true, role: true, organizationId: true },
  });
  if (!target || target.organizationId !== organizationId) {
    throw { status: 404, message: '사용자를 찾을 수 없습니다.' };
  }

  // employee / instructor / nutritionist 역할에만 적용 가능
  if (target.role !== 'employee' && target.role !== 'instructor' && target.role !== 'nutritionist') {
    throw {
      status: 400,
      message: '직원(employee/instructor/nutritionist) 역할에만 메뉴 권한을 설정할 수 있습니다.',
    };
  }

  return prisma.user.update({
    where: { id, organizationId },
    data: { adminPagePermissions: permissions === null ? Prisma.JsonNull : permissions },
  });
}

export async function getRolePermissionTemplates(organizationId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { rolePermissionTemplates: true },
  });
  return org?.rolePermissionTemplates ?? {};
}

export async function saveRolePermissionTemplates(organizationId: string, templates: unknown) {
  const updated = await prisma.organization.update({
    where: { id: organizationId },
    data: { rolePermissionTemplates: templates as Prisma.InputJsonValue },
    select: { rolePermissionTemplates: true },
  });
  return updated.rolePermissionTemplates;
}

export async function getMobilePermissionTemplates(organizationId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { mobilePagePermissionTemplates: true },
  });
  return org?.mobilePagePermissionTemplates ?? {};
}

export async function saveMobilePermissionTemplates(organizationId: string, templates: unknown) {
  const updated = await prisma.organization.update({
    where: { id: organizationId },
    data: { mobilePagePermissionTemplates: templates as Prisma.InputJsonValue },
    select: { mobilePagePermissionTemplates: true },
  });
  return updated.mobilePagePermissionTemplates;
}
