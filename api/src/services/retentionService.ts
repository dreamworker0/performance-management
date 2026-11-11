import { prisma } from '../lib/prisma.js';
import { purgeOrganizationData } from './organizationPurgeService.js';
import { removeUserFromOrg } from './userService.js';

/**
 * 보관 기한 정리 — Cloud Scheduler 가 매일 부른다(routes/internal.ts). 계획 2단계.
 * docs/plans/2026-10-05-org-purge-plan.md
 *
 * 1. 삭제(유예) 30일이 지난 기관을 파기한다(organizationPurgeService 재사용).
 *    처리방침에 "삭제 30일 뒤 파기"를 약속하려면 사람이 누르는 것에 기대면 안 된다.
 *    반려된 신청서도 반려 후 90일이 지나면 같은 방식으로 파기한다(2026-10-05 추가) —
 *    승인되지 않은 신청자의 이름·연락처·이메일·고유번호증 사본이 기한 없이 남던 문제.
 *    반려를 "대기로 되돌리기" 하면 rejectedAt 이 지워지므로 대상에서 빠진다.
 * 2. 파기된 기관의 감사 로그는 파기 후 2년이 지나면 지운다(결정 D3 — 접속기록 법정 보관 2년).
 * 3. 파기된 기관의 결제 기록은 결제 후 5년이 지나면 지운다(결정 D1 — 세법상 증빙 보관).
 * 4. 승인 30일이 지난 기관의 고유번호증 사본 URL 을 비운다. 파일은 Functions dailyNightlyBatch 가
 *    04:30 에 Storage 에서 지우고 Firestore 미러만 비운다 — Functions 는 PG 에 닿지 않아
 *    정본에 지워진 파일 URL 이 남던 것을 여기서(04:40) 같은 기준으로 맞춘다.
 *
 * 기관 단위로 실패를 격리한다 — 한 기관이 실패해도 나머지는 계속한다. 다음 날 다시 돈다.
 * 활성 기관(파기되지 않은 기관)의 감사 로그·결제는 건드리지 않는다.
 *
 * dryRun 이면 대상만 세고 아무것도 지우지 않는다(처음 켤 때 확인용).
 */

export const ORG_PURGE_GRACE_DAYS = 30;
export const REJECTED_APPLICATION_RETENTION_DAYS = 90;
export const PURGED_ORG_AUDIT_RETENTION_YEARS = 2;
export const PURGED_ORG_PAYMENT_RETENTION_YEARS = 5;
/** functions/src/dailyNightlyBatch.ts 의 고유번호증 사본 정리 기준과 같아야 한다. */
export const CERTIFICATE_IMAGE_RETENTION_DAYS = 30;

/** 자동 파기의 감사 로그 행위자. 사람이 아니라 스케줄러라는 표시. */
export const RETENTION_ACTOR = 'system:retention';

function daysAgo(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

function yearsAgo(now: Date, years: number): Date {
  const d = new Date(now);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d;
}

export interface RetentionResult {
  dryRun: boolean;
  purgedOrganizations: Array<{ id: string; ok: boolean; error?: string; externalFailures?: string[] }>;
  deletedAuditLogs: number;
  deletedPayments: number;
  clearedCertificateImageUrls: number;
}

export async function runRetention(opts: { dryRun?: boolean; now?: Date } = {}): Promise<RetentionResult> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun === true;

  // 1. 유예 30일이 지난 삭제 기관 + 반려 90일이 지난 신청서.
  //    (Organization 은 테넌트 루트라 organizationId 가 없다)
  const expiredOrgs = await prisma.organization.findMany({
    where: {
      purgedAt: null,
      OR: [
        { status: 'deleted', deletedAt: { lte: daysAgo(now, ORG_PURGE_GRACE_DAYS) } },
        { status: 'rejected', rejectedAt: { lte: daysAgo(now, REJECTED_APPLICATION_RETENTION_DAYS) } },
      ],
    },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });

  const purgedOrganizations: RetentionResult['purgedOrganizations'] = [];
  for (const { id } of expiredOrgs) {
    if (dryRun) {
      purgedOrganizations.push({ id, ok: true });
      continue;
    }
    try {
      const res = await purgeOrganizationData(id, (uid) => removeUserFromOrg(uid), RETENTION_ACTOR);
      purgedOrganizations.push({ id, ok: res.ok, ...(res.ok ? {} : { externalFailures: res.externalFailures }) });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      console.error('[retention] 기관 자동 파기 실패', { orgId: id, error });
      purgedOrganizations.push({ id, ok: false, error });
    }
  }

  // 2·3. 파기된 기관에만 적용한다.
  const auditCutoffOrgs = await prisma.organization.findMany({
    where: { purgedAt: { lte: yearsAgo(now, PURGED_ORG_AUDIT_RETENTION_YEARS) } },
    select: { id: true },
  });
  const purgedOrgs = await prisma.organization.findMany({
    where: { purgedAt: { not: null } },
    select: { id: true },
  });
  const auditOrgIds = auditCutoffOrgs.map((o) => o.id);
  const purgedOrgIds = purgedOrgs.map((o) => o.id);
  const paymentCutoff = yearsAgo(now, PURGED_ORG_PAYMENT_RETENTION_YEARS);

  let deletedAuditLogs = 0;
  let deletedPayments = 0;
  if (auditOrgIds.length > 0) {
    // 감사 로그는 append-only 지만, 보관 기한 경과분 파기는 유일한 예외다(auditLogService 원칙 4).
    const where = { organizationId: { in: auditOrgIds } };
    deletedAuditLogs = dryRun
      ? await prisma.auditLog.count({ where })
      : (await prisma.auditLog.deleteMany({ where })).count;
  }
  if (purgedOrgIds.length > 0) {
    const where = { organizationId: { in: purgedOrgIds }, createdAt: { lte: paymentCutoff } };
    deletedPayments = dryRun
      ? await prisma.payment.count({ where })
      : (await prisma.payment.deleteMany({ where })).count;
  }

  // 4. 승인 30일 지난 기관의 고유번호증 사본 URL.
  const certWhere = {
    status: 'approved' as const,
    approvedAt: { lte: daysAgo(now, CERTIFICATE_IMAGE_RETENTION_DAYS) },
    AND: [{ uniqueNumberImageUrl: { not: null } }, { uniqueNumberImageUrl: { not: '' } }],
  };
  const clearedCertificateImageUrls = dryRun
    ? await prisma.organization.count({ where: certWhere })
    : (await prisma.organization.updateMany({ where: certWhere, data: { uniqueNumberImageUrl: null } })).count;

  const result = { dryRun, purgedOrganizations, deletedAuditLogs, deletedPayments, clearedCertificateImageUrls };
  console.info('[retention] 보관 기한 정리 완료', {
    dryRun,
    purgedOrganizations: purgedOrganizations.length,
    // 기관 id 는 개인정보가 아니다. 시험 실행 결과를 로그에서 바로 확인하려고 남긴다.
    organizationIds: purgedOrganizations.map((o) => o.id),
    failedOrganizations: purgedOrganizations.filter((o) => !o.ok).map((o) => o.id),
    deletedAuditLogs,
    deletedPayments,
    clearedCertificateImageUrls,
  });
  return result;
}
