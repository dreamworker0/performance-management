import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma.js';
import { mirrorOrgUpdate, assignUniqueInviteCode } from './organizationService.js';
import { recordAudit, AuditAction } from './auditLogService.js';
import type { Logger } from 'pino';

/**
 * 기관 신청·승인 워크플로 서비스.
 *
 * 라우트(routes/organizations.ts)는 게이트·파싱·호출·응답만 하고 DB 접근·Storage 업로드·
 * Firestore 미러 쓰기는 여기 모인다. 3차 라운드 W4에서 옮겼고 로직은 무변경이다.
 *
 * 4xx·5xx 는 { status, message } 로 throw한다 — 라우트가 같은 형태로 되돌린다.
 *
 * organizationId 조건이 없는 이유: 이 서비스가 다루는 것은 Organization 자체다.
 * Organization 은 테넌트 그 자체라 organizationId 컬럼이 없고, 격리는 라우트 권한
 * (requireSuperAdmin)과 자기 참조 조건(id·applicantUid)이 담당한다. orgIsolation
 * 기계 검사의 TENANT_ROOT_MODELS 가 이 모델을 이미 면제한다.
 */

// ── 신청 접수 ────────────────────────────────────────────────────
export async function createApplication(
  uid: string,
  payload: {
    orgName: string;
    applicantName: string;
    applicantEmail: string;
    applicantPhone: string;
    message?: string;
    imageBase64: string;
    imageMimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  },
  logger: Logger,
) {
  const email = payload.applicantEmail.toLowerCase();

  // 동일 이메일로 pending/approved 기관이 있으면 중복 신청 차단 (rejected는 재신청 허용)
  const existing = await prisma.organization.findFirst({
    where: { applicantEmail: email, status: { in: ['pending', 'approved'] }, purgedAt: null },
    select: { id: true },
  });
  if (existing) {
    throw { status: 409, message: '이미 신청한 기관이 있습니다. 이메일로 발송된 초대 코드를 확인하거나, 문의해주세요.' };
  }

  // 이미지 디코딩·용량 검증
  const base64Data = payload.imageBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
  let fileBuffer: Buffer;
  try {
    fileBuffer = Buffer.from(base64Data, 'base64');
  } catch {
    throw { status: 400, message: '잘못된 이미지 형식입니다.' };
  }
  if (fileBuffer.byteLength > 5 * 1024 * 1024) {
    throw { status: 400, message: '파일 크기는 5MB를 초과할 수 없습니다.' };
  }

  // PG 신청 행 생성 (code는 임시 유일값 — 승인 시 초대 코드가 별도 발급됨)
  const org = await prisma.organization.create({
    data: {
      name: payload.orgName,
      code: `APP-${randomUUID().slice(0, 12).toUpperCase()}`,
      status: 'pending',
      applicantUid: uid,
      applicantEmail: email,
      applicantName: payload.applicantName,
      applicantPhone: payload.applicantPhone,
      message: payload.message ?? '',
      aiVerified: false,
    },
  });

  // 증빙서류 Storage 업로드 (실패 시 신청 행 롤백)
  let uniqueNumberImageUrl: string;
  try {
    const { getStorage } = await import('firebase-admin/storage');
    const bucketName =
      process.env.FIREBASE_STORAGE_BUCKET
      ?? `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`;
    const bucket = getStorage().bucket(bucketName);
    const ext = payload.imageMimeType === 'application/pdf' ? 'pdf' : 'jpg';
    const filePath = `organizations/${org.id}/uniqueNumberImage.${ext}`;
    const token = randomUUID();
    await bucket.file(filePath).save(fileBuffer, {
      metadata: {
        contentType: payload.imageMimeType,
        metadata: { firebaseStorageDownloadTokens: token },
      },
    });
    uniqueNumberImageUrl =
      `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filePath)}?alt=media&token=${token}`;
  } catch (uploadErr) {
    logger.error({ err: uploadErr }, '기관 신청 서류 업로드 실패 — 신청 롤백');
    await prisma.organization.delete({ where: { id: org.id } }).catch(() => {});
    throw { status: 500, message: '신청을 처리하는 중에 시스템 오류가 발생했습니다.' };
  }

  await prisma.organization.update({ where: { id: org.id }, data: { uniqueNumberImageUrl } });

  // FS 미러 생성 → notifyNewApplication 트리거(관리자 알림) 발화
  await mirrorOrgUpdate(org.id, {
    name: org.name,
    applicantUid: uid,
    applicantEmail: email,
    applicantName: payload.applicantName,
    applicantPhone: payload.applicantPhone,
    message: payload.message ?? '',
    status: 'pending',
    aiVerified: false,
    uniqueNumberImageUrl,
    createdAt: org.createdAt,
    updatedAt: new Date(),
  });

  return { orgId: org.id, email, uniqueNumberImageUrl };
}

// ── 내 신청 상태 ─────────────────────────────────────────────────
export async function getMyApplication(uid: string) {
  const app = await prisma.organization.findFirst({
    where: { applicantUid: uid, purgedAt: null },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, name: true, status: true, rejectReason: true,
      createdAt: true, approvedAt: true, rejectedAt: true,
    },
  });
  if (!app) {
    throw { status: 404, message: '신청 내역이 없습니다.' };
  }
  return app;
}

// ── 신청 목록 ────────────────────────────────────────────────────
export async function listApplications(status: 'pending' | 'rejected') {
  return prisma.organization.findMany({
    where: { status, purgedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
}

// ── 승인 ─────────────────────────────────────────────────────────
// autoApproved: 자동 심사(applicationAutoVerifyService)가 승인했는지. 미러에 남기면
// Functions notifyNewApplication이 승인 메일·알림톡을 보낸다. 수동 승인은 화면이 직접
// 보내므로 false로 덮어 이중 발송을 막는다.
export async function approveApplication(
  actorUid: string,
  orgId: string,
  opts: { autoApproved?: boolean } = {},
) {
  const target = await prisma.organization.findFirst({ where: { id: orgId, purgedAt: null } });
  if (!target) {
    throw { status: 404, message: '기관을 찾을 수 없습니다.' };
  }

  const approvedAt = new Date();
  const inviteCode = await assignUniqueInviteCode(orgId, {
    status: 'approved', approvedAt, rejectedAt: null, rejectReason: null,
  });
  await mirrorOrgUpdate(orgId, {
    status: 'approved', approvedAt, inviteCode, rejectedAt: null, rejectReason: null,
    autoApproved: opts.autoApproved === true,
  });

  const org = await prisma.organization.findUnique({ where: { id: orgId } });

  // 기관 승인은 그 기관의 모든 사용자에게 접근을 여는 행위다.
  // organizationId 는 null 로 둔다 — 슈퍼관리자 행위는 특정 기관에 속하지 않는다.
  // 대상 기관은 targetId 로 남는다.
  await recordAudit({
    organizationId: null,
    action: AuditAction.ORGANIZATION_DECISION,
    actorUid,
    targetType: 'Organization',
    targetId: orgId,
    metadata: { decision: 'approved', auto: opts.autoApproved === true },
  });

  return org;
}

// ── 거절 ─────────────────────────────────────────────────────────
// autoRejected: 자동 심사가 거절했는지. 미러에 남기면 Functions가 거절 메일을 보낸다.
export async function rejectApplication(
  actorUid: string,
  orgId: string,
  reason: string,
  opts: { autoRejected?: boolean } = {},
) {
  const rejectedAt = new Date();
  const org = await prisma.organization.update({
    where: { id: orgId },
    data: { status: 'rejected', rejectedAt, rejectReason: reason },
  });
  await mirrorOrgUpdate(orgId, {
    status: 'rejected', rejectedAt, rejectReason: reason, autoRejected: opts.autoRejected === true,
  });

  // 거절 사유는 슈퍼관리자가 직접 쓴 문장이라 개인정보가 섞일 수 있다 —
  // 사유 원문은 organizations 테이블에 이미 있으므로 여기엔 길이만 남긴다.
  await recordAudit({
    organizationId: null,
    action: AuditAction.ORGANIZATION_DECISION,
    actorUid,
    targetType: 'Organization',
    targetId: orgId,
    metadata: { decision: 'rejected', reasonLength: reason.length, auto: opts.autoRejected === true },
  });

  return org;
}

// ── 거절 취소 → 대기 복귀 ────────────────────────────────────────
export async function restoreApplication(orgId: string) {
  const org = await prisma.organization.update({
    where: { id: orgId },
    data: { status: 'pending', rejectedAt: null, rejectReason: null },
  });
  await mirrorOrgUpdate(orgId, {
    status: 'pending', rejectedAt: null, rejectReason: null, autoRejected: false, autoApproved: false,
  });
  return org;
}

// ── AI 재분석 결과 저장 ──────────────────────────────────────────
export async function saveAiVerify(
  orgId: string,
  data: {
    aiVerified: boolean;
    aiVerifyDetail?: Record<string, unknown>;
    uniqueNumber?: string;
    address?: string;
  },
) {
  const org = await prisma.organization.update({
    where: { id: orgId },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: data as any,
  });
  await mirrorOrgUpdate(orgId, data);
  return org;
}
