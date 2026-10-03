import { prisma } from '../lib/prisma.js';
import {
  mirrorOrgUpdate, mirrorOrgDelete, assignUniqueInviteCode, generateInviteCode,
} from './organizationService.js';

/**
 * 기관 CRUD·설정 서비스 — 3차 라운드 W4에서 routes/organizations.ts 에서 옮겼다.
 * 쿼리·판정은 무변경이고, 4xx·5xx 는 { status, message } 로 throw 한다.
 *
 * organizationService.ts 와 파일을 나눈 이유는 테스트 때문이다.
 * organizations.workflow.routes.test.ts 가 organizationService.js 를 모듈 통째로
 * 목킹하면서 미러 헬퍼 넷만 노출한다. 여기 함수들을 그 파일에 함께 두면 테스트에서
 * undefined 가 되어 500이 난다. 실제로 한 번 그렇게 깨졌다.
 * 파일을 나누면 이 서비스는 목킹된 미러 헬퍼와 목킹된 prisma 를 그대로 쓰므로
 * 기존 테스트가 무수정으로 통과한다.
 *
 * organizationId 조건이 없는 이유: 다루는 대상이 Organization 자체다. 테넌트 그
 * 자체라 organizationId 컬럼이 없고, 격리는 라우트 권한(requireSuperAdmin 또는
 * 자기 기관 admin 확인)이 담당한다. orgIsolation 의 TENANT_ROOT_MODELS 가 이
 * 모델을 이미 면제한다.
 */

/** 전체 기관 목록. 영구 삭제(purgedAt)된 행은 제외한다. */
export async function listOrganizations() {
  return prisma.organization.findMany({
    where: { purgedAt: null },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { users: true } } },
  });
}

/** 슈퍼관리자 수동/일괄 등록 — 승인 상태로 만들고 초대 코드를 즉시 발급한다. */
export async function createOrganization(data: Record<string, unknown> & { code?: string }) {
  // code 미지정 시 유일값 자동 생성 (충돌 시 재시도)
  let org = null;
  for (let attempt = 0; attempt < 5 && !org; attempt++) {
    const code = data.code ?? `ORG-${generateInviteCode()}`;
    try {
      org = await prisma.organization.create({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: { ...data, code, status: 'approved', approvedAt: new Date() } as any,
      });
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002' && !data.code) continue;
      throw err;
    }
  }
  if (!org) {
    throw { status: 500, message: '기관 코드 생성에 실패했습니다.' };
  }

  const inviteCode = await assignUniqueInviteCode(org.id);
  await mirrorOrgUpdate(org.id, {
    name: org.name,
    address: org.address ?? null,
    phone: org.phone ?? null,
    uniqueNumber: (data.uniqueNumber as string | undefined) ?? null,
    adminEmail: (data.adminEmail as string | undefined) ?? null,
    representativeName: (data.representativeName as string | undefined) ?? null,
    status: 'approved',
    inviteCode,
    approvedAt: org.approvedAt,
    createdAt: org.createdAt,
  });
  return { ...org, inviteCode };
}

/**
 * 영구 삭제 — 소속 직원을 전부 무소속으로 돌린 뒤 purgedAt 을 찍는다.
 * PG 행은 FK 무결성(실적·이용자 등) 때문에 지우지 않고 목록에서만 제외한다.
 */
export async function purgeOrganization(
  orgId: string,
  removeMember: (userId: string) => Promise<unknown>,
) {
  const members = await prisma.user.findMany({
    where: { organizationId: orgId },
    select: { id: true },
  });
  for (const m of members) {
    await removeMember(m.id);
  }
  await prisma.organization.update({
    where: { id: orgId },
    data: { status: 'deleted', deletedAt: new Date(), purgedAt: new Date(), inviteCode: null },
  });
  await mirrorOrgDelete(orgId);
  return { ok: true, removedMembers: members.length };
}

/** 삭제(soft) — 30일 내 복구 가능. 소속 직원 접근은 authenticate 가 status 로 막는다. */
export async function softDeleteOrganization(orgId: string) {
  const deletedAt = new Date();
  const org = await prisma.organization.update({
    where: { id: orgId },
    data: { status: 'deleted', deletedAt },
  });
  await mirrorOrgUpdate(orgId, { status: 'deleted', deletedAt });
  return org;
}

/** 삭제 기관 복구. */
export async function restoreOrganization(orgId: string) {
  const org = await prisma.organization.update({
    where: { id: orgId },
    data: { status: 'approved', deletedAt: null },
  });
  await mirrorOrgUpdate(orgId, { status: 'approved', deletedAt: null });
  return org;
}

/** 초대 코드 재발급. 호출 권한(자기 기관 admin 또는 슈퍼관리자)은 라우트가 본다. */
export async function reissueInviteCode(orgId: string) {
  const inviteCode = await assignUniqueInviteCode(orgId);
  await mirrorOrgUpdate(orgId, { inviteCode });
  return { inviteCode };
}

/** 지도 좌표 수정. 범위 검증은 라우트의 zod 가 한다. */
export async function updateCoordinates(orgId: string, lat: number, lng: number) {
  const org = await prisma.organization.update({ where: { id: orgId }, data: { lat, lng } });
  await mirrorOrgUpdate(orgId, { lat, lng });
  return org;
}

/**
 * 기관 관리 화면(직원 초대·설정)만 쓰는 필드 — 초대 코드, 신청·심사 정보, 고유번호증.
 * 관리 권한이 없는 역할에게는 내보내지 않는다(초대 코드가 새면 차단된 직원이 재가입 경로를 얻는다).
 */
const ORG_MANAGER_ONLY_FIELDS = [
  'inviteCode', 'applicantUid', 'applicantEmail', 'applicantName', 'applicantPhone', 'message',
  'adminEmail', 'uniqueNumber', 'uniqueNumberImageUrl', 'aiVerified', 'aiVerifyDetail', 'rejectReason',
] as const;

/** 관리 권한이 없는 호출자에게 줄 기관 정보 — 관리 전용 필드를 뺀다. */
export function stripOrgManagerFields<T extends object>(org: T): Omit<T, (typeof ORG_MANAGER_ONLY_FIELDS)[number]> {
  const out = { ...org } as Record<string, unknown>;
  for (const k of ORG_MANAGER_ONLY_FIELDS) delete out[k];
  return out as Omit<T, (typeof ORG_MANAGER_ONLY_FIELDS)[number]>;
}

/** 내 기관 정보 조회. */
export async function getOrganizationById(orgId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    include: { _count: { select: { users: true } } },
  });
  if (!org) {
    throw { status: 404, message: '기관을 찾을 수 없습니다.' };
  }
  return org;
}

/**
 * 기관 정보 수정 공통 처리 — 기관 정보 쓰기의 단일 창구.
 * PG(사본)를 갱신하고, 워크플로 정본인 Firestore organizations/{id}에 미러한다.
 * 클라이언트가 두 저장소를 각각 쓰던 이중 경로를 서버로 일원화한다.
 * Firestore 미러 실패는 그대로 throw(5xx) — 정본·미러 불일치를 성공으로 위장하지 않음, 재시도는 멱등.
 * (docs/plans/2026-07-06-data-boundary-unify.md)
 */
export async function applyOrgUpdate(
  orgId: string,
  data: Record<string, unknown>,
  opts: { allowMissingPgRow?: boolean } = {},
) {
  // Firestore 전용 필드는 PG 컬럼이 없으므로 분리한다.
  const { adminEmail, approvalLine, hideApprovalLine, ...pgData } = data;

  let org: unknown = null;
  try {
    // Zod 출력 타입과 Prisma 입력 타입의 nullable/JSON 처리 차이로 정확 매핑이 어려움 — 검증은 Zod가 보장.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    org = await prisma.organization.update({ where: { id: orgId }, data: pgData as any });
  } catch (err) {
    // PG에 사본이 없는 기관(아직 가입자 0명) — Firestore가 유일한 원본이므로 미러만 진행.
    if (!(opts.allowMissingPgRow && (err as { code?: string }).code === 'P2025')) throw err;
  }

  const mirror: Record<string, unknown> = {};
  if (data.name !== undefined) mirror.name = data.name;
  if (data.address !== undefined) mirror.address = data.address;
  if (data.phone !== undefined) mirror.phone = data.phone;
  if (adminEmail !== undefined) mirror.adminEmail = adminEmail;
  if (approvalLine !== undefined) mirror.approvalLine = approvalLine;
  if (hideApprovalLine !== undefined) mirror.hideApprovalLine = hideApprovalLine;

  if (Object.keys(mirror).length > 0) {
    const { getFirestore } = await import('firebase-admin/firestore');
    await getFirestore().collection('organizations').doc(orgId).update(mirror);
  }

  return org;
}
