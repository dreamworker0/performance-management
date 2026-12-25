import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { BULK_TX_OPTIONS } from '../lib/bulkLimits.js';
import { recordAudit, AuditAction } from './auditLogService.js';
import { mirrorOrgDelete } from './organizationService.js';

/** 관례: 4xx 는 { status, message } 로 throw 하고 라우터가 같은 형태로 돌려준다. */
function httpError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

/**
 * 기관 영구 삭제 — 기관 데이터를 실제로 파기한다(2026-10-05).
 *
 * 그전의 영구 삭제는 직원 소속을 풀고 purgedAt 만 찍었다. 이용자(이름·생년월일·
 * 연락처·주소)·실적·상담이 PostgreSQL 에 기한 없이 남아, 처리방침의 "완전히 파기된다"와
 * 어긋났고 개인정보 보호법 제21조(목적 달성 시 지체 없이 파기)와도 맞지 않았다.
 * 계획: docs/plans/2026-10-05-org-purge-plan.md
 *
 * ── 무엇을 지우고 무엇을 남기나 ──────────────────────────────────
 * 지운다: 실적(삭제분 포함)·상담·출석부 명단·이용자(프로필·상태 이력은 CASCADE)·사업·
 *        단체·마스터(행정동·소득·단체유형)·팀·실적 변경 이력, Firestore·Storage 의 기관 데이터.
 * 남긴다(결정 D1~D4):
 *   - 기관 행: 이름·id 만 남긴 묘비. 신청자·대표자 등 개인정보 칸은 비운다.
 *   - 결제 기록: 세법상 증빙 보관 의무(5년). 개인정보는 uid 뿐이다.
 *   - 감사 로그: 접속기록 법정 보관(2년). 기한 경과 파기는 2단계(자동화)에서 한다.
 *   - 직원 계정: 전역 계정이라 소속만 푼다(다른 기관에 다시 가입할 수 있다).
 *   - 피드백: 직원이 운영자에게 보낸 플랫폼 문의라 기관 데이터가 아니다.
 *
 * ── 안전장치 ───────────────────────────────────────────────────
 * - "삭제됨(유예 중)"·"반려됨" 기관만 받는다. 승인된 기관을 곧바로 파기하는 길을 막는다.
 * - 조직 FK 가 전부 RESTRICT 라 자식부터 지운다. 모든 쿼리에 organizationId 를 건다.
 * - PostgreSQL 은 한 트랜잭션이다. Firestore·Storage 는 그 뒤에 지우고 묶을 수 없으므로
 *   **다시 실행해도 안전하게(멱등)** 만든다 — 이미 파기된 기관에 다시 부르면 남은 것만 지운다.
 */

/** 파기 대상 표와 지운 건수. 감사 로그 metadata 와 화면 미리보기에 같이 쓴다. */
export interface PurgeCounts {
  performanceRecords: number;
  counselingRecords: number;
  programEnrollments: number;
  clientStatusChanges: number;
  clients: number;
  categories: number;
  categoryYearPolicies: number;
  partnerOrganizations: number;
  partnerTypes: number;
  adminDistricts: number;
  incomeBrackets: number;
  teams: number;
  performanceChangeLogs: number;
  /** 가입 전 직원 사전 등록 — 아직 가입하지 않은 사람의 이름·이메일이다. */
  preRegisteredEmployees: number;
  /** 급식 운영일지(2026-10-15 PG 이관) — 사진은 Storage 정리 단계가 지운다. */
  mealServiceLogs: number;
  /** 기관 휴일(2026-10-16 PG 이관) */
  customHolidays: number;
  /** 인앱 알림(2026-10-16 PG 이관) — 소속을 떠난 직원 것도 기관 기준으로 지운다. */
  inAppNotifications: number;
  /** 기관 공지 원본과 받은 사람별 읽음 기록(2026-12-25) */
  notices: number;
  noticeRecipients: number;
}

/** 기관 행에서 비우는 개인정보·증빙 칸. 이름(name)·code 는 묘비로 남긴다. */
const ORG_PII_CLEARED = {
  address: null,
  phone: null,
  applicantUid: null,
  applicantEmail: null,
  applicantName: null,
  applicantPhone: null,
  message: null,
  representativeName: null,
  adminEmail: null,
  // Json 칸은 SQL NULL 로 비운다(Prisma.DbNull) — null 리터럴은 Json 에 쓸 수 없다.
  approvalLine: Prisma.DbNull,
  uniqueNumber: null,
  uniqueNumberImageUrl: null,
  aiVerifyDetail: Prisma.DbNull,
  rejectReason: null,
  lat: null,
  lng: null,
  inviteCode: null,
};

const PURGEABLE_STATUSES = new Set(['deleted', 'rejected']);

async function loadPurgeTarget(orgId: string) {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true, status: true, purgedAt: true },
  });
  if (!org) throw httpError(404, '기관을 찾을 수 없습니다.');
  if (!PURGEABLE_STATUSES.has(org.status)) {
    throw httpError(409, '삭제(유예) 상태이거나 반려된 기관만 영구 삭제할 수 있습니다. 먼저 기관을 삭제해 주세요.');
  }
  return org;
}

/**
 * 영구 삭제하면 무엇이 몇 건 사라지는지 센다(화면 확인창). 지우지 않는다.
 * 실적은 soft delete 된 것까지 센다 — 파기는 삭제분까지 지운다.
 */
export async function previewOrganizationPurge(orgId: string) {
  const org = await loadPurgeTarget(orgId);
  const where = { organizationId: orgId };
  const [
    activeRecords, deletedRecords, counselingRecords, programEnrollments, clientStatusChanges, clients,
    categories, categoryYearPolicies, partnerOrganizations, partnerTypes, adminDistricts, incomeBrackets,
    teams, performanceChangeLogs, preRegisteredEmployees, mealServiceLogs, customHolidays, inAppNotifications,
    notices, noticeRecipients, members,
  ] = await Promise.all([
    prisma.performanceRecord.count({ where }),
    // deletedAt 을 명시하면 soft delete 확장이 덮어쓰지 않는다(lib/prisma.ts escape hatch).
    prisma.performanceRecord.count({ where: { organizationId: orgId, deletedAt: { not: null } } }),
    prisma.counselingRecord.count({ where }),
    prisma.programEnrollment.count({ where }),
    prisma.clientStatusChange.count({ where }),
    prisma.client.count({ where }),
    prisma.category.count({ where }),
    prisma.categoryYearPolicy.count({ where }),
    prisma.partnerOrganization.count({ where }),
    prisma.partnerType.count({ where }),
    prisma.adminDistrict.count({ where }),
    prisma.incomeBracket.count({ where }),
    prisma.team.count({ where }),
    prisma.performanceChangeLog.count({ where }),
    prisma.preRegisteredEmployee.count({ where }),
    prisma.mealServiceLog.count({ where }),
    prisma.customHoliday.count({ where }),
    prisma.inAppNotification.count({ where }),
    prisma.orgNotice.count({ where }),
    prisma.orgNoticeRecipient.count({ where }),
    prisma.user.count({ where }),
  ]);
  const counts: PurgeCounts = {
    performanceRecords: activeRecords + deletedRecords,
    counselingRecords, programEnrollments, clientStatusChanges, clients, categories,
    categoryYearPolicies, partnerOrganizations, partnerTypes, adminDistricts, incomeBrackets,
    teams, performanceChangeLogs, preRegisteredEmployees, mealServiceLogs, customHolidays, inAppNotifications,
    notices, noticeRecipients,
  };
  return { id: org.id, name: org.name, status: org.status, alreadyPurged: !!org.purgedAt, members, counts };
}

/** PostgreSQL 파기 — 자식부터 부모 순서. 한 트랜잭션. */
async function purgePostgres(orgId: string): Promise<PurgeCounts> {
  return prisma.$transaction(async (tx) => {
    const where = { organizationId: orgId };
    // deleteMany 는 soft delete 읽기 확장 대상이 아니라 삭제분까지 실제로 지워진다.
    const performanceRecords = (await tx.performanceRecord.deleteMany({ where })).count;
    const counselingRecords = (await tx.counselingRecord.deleteMany({ where })).count;
    // 사업 FK 가 RESTRICT 라 사업보다 먼저.
    const programEnrollments = (await tx.programEnrollment.deleteMany({ where })).count;
    // 이용자를 지우면 CASCADE 로 함께 지워지지만, 건수를 남기려고 먼저 지운다.
    const clientStatusChanges = (await tx.clientStatusChange.deleteMany({ where })).count;
    // 이용자 프로필(ClientProfile)은 organizationId 가 없고 Client 에 CASCADE 로 묶여 함께 지워진다.
    const clients = (await tx.client.deleteMany({ where })).count;
    // 상위 사업 FK 는 SET NULL 이라 한 번에 지워도 된다.
    const categories = (await tx.category.deleteMany({ where })).count;
    const categoryYearPolicies = (await tx.categoryYearPolicy.deleteMany({ where })).count;
    // 단체 → 단체유형 FK 가 RESTRICT 라 단체가 먼저.
    const partnerOrganizations = (await tx.partnerOrganization.deleteMany({ where })).count;
    const partnerTypes = (await tx.partnerType.deleteMany({ where })).count;
    const adminDistricts = (await tx.adminDistrict.deleteMany({ where })).count;
    const incomeBrackets = (await tx.incomeBracket.deleteMany({ where })).count;
    // 사전 등록 → 팀 복합 FK 가 NO ACTION 이라 팀보다 먼저.
    const preRegisteredEmployees = (await tx.preRegisteredEmployee.deleteMany({ where })).count;
    // 직원의 teamId 는 소속 해제(removeUserFromOrg)에서 이미 비웠다. 남아 있어도 FK 는 SET NULL.
    const teams = (await tx.team.deleteMany({ where })).count;
    const performanceChangeLogs = (await tx.performanceChangeLog.deleteMany({ where })).count;
    // 급식 운영일지는 다른 표를 참조하지 않는다(사업·작성자 FK 없음) — 순서 제약 없음.
    const mealServiceLogs = (await tx.mealServiceLog.deleteMany({ where })).count;
    const customHolidays = (await tx.customHoliday.deleteMany({ where })).count;
    // 기관 FK 가 RESTRICT 다. 받는 사람(User) FK 는 CASCADE 지만 직원 계정은 파기 대상이 아니다.
    const inAppNotifications = (await tx.inAppNotification.deleteMany({ where })).count;
    // 읽음 기록은 공지에 CASCADE 로 묶여 있지만, 건수를 남기려고 먼저 지운다.
    const noticeRecipients = (await tx.orgNoticeRecipient.deleteMany({ where })).count;
    const notices = (await tx.orgNotice.deleteMany({ where })).count;

    await tx.organization.update({
      where: { id: orgId },
      data: {
        ...ORG_PII_CLEARED,
        status: 'deleted',
        purgedAt: new Date(),
      },
    });

    return {
      performanceRecords, counselingRecords, programEnrollments, clientStatusChanges, clients, categories,
      categoryYearPolicies, partnerOrganizations, partnerTypes, adminDistricts, incomeBrackets, teams,
      performanceChangeLogs, preRegisteredEmployees, mealServiceLogs, customHolidays, inAppNotifications,
      notices, noticeRecipients,
    };
  }, BULK_TX_OPTIONS);
}

/** Firestore·Storage 정리 단계. 단계별로 실패를 모아 돌려준다(멱등 — 다시 부르면 남은 것만 지운다). */
async function purgeExternal(orgId: string): Promise<string[]> {
  const failures: string[] = [];
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      failures.push(name);
      console.error('[org-purge] 외부 데이터 정리 실패', {
        orgId, step: name, error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore();
  const deleteWhereOrg = async (collection: string) => {
    // 한 번에 500건씩(배치 한도) 지운다.
    for (;;) {
      const snap = await db.collection(collection).where('organizationId', '==', orgId).limit(500).get();
      if (snap.empty) return;
      const batch = db.batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  };

  // 기관 문서와 하위 컬렉션(customHolidays·preRegistered·stats) — 상위 문서만 지우면 하위가 남는다.
  // preRegistered 에는 가입하지 않은 사람의 이름·이메일이 있다.
  await step('firestore:organization', () => mirrorOrgDelete(orgId));
  await step('firestore:mealServiceLogs', () => deleteWhereOrg('mealServiceLogs'));
  await step('firestore:notifications', () => deleteWhereOrg('notifications'));

  const { getStorage } = await import('firebase-admin/storage');
  const bucketName =
    process.env.FIREBASE_STORAGE_BUCKET ?? `${process.env.FIREBASE_PROJECT_ID}.firebasestorage.app`;
  const bucket = getStorage().bucket(bucketName);
  // 고유번호증 사본, 급식 사진.
  await step('storage:organizations', () => bucket.deleteFiles({ prefix: `organizations/${orgId}/` }));
  await step('storage:mealServicePhotos', () => bucket.deleteFiles({ prefix: `mealServicePhotos/${orgId}/` }));

  return failures;
}

/**
 * 기관을 영구 삭제(파기)한다. 슈퍼관리자 전용(routes/organizations.ts).
 *
 * 1) 직원 소속 해제 → 2) PostgreSQL 파기(트랜잭션) → 3) Firestore·Storage 정리 → 4) 감사 로그.
 * 3)이 일부 실패해도 2)는 되돌리지 않는다 — 응답의 externalFailures 를 보고 다시 부르면 된다.
 */
export async function purgeOrganizationData(
  orgId: string,
  removeMember: (userId: string) => Promise<unknown>,
  actorUid: string,
) {
  const org = await loadPurgeTarget(orgId);

  const members = await prisma.user.findMany({ where: { organizationId: orgId }, select: { id: true } });
  for (const m of members) {
    await removeMember(m.id);
  }

  const deleted = await purgePostgres(orgId);
  const externalFailures = await purgeExternal(orgId);

  // organizationId 는 null 로 둔다 — 기관 감사 로그 화면이 아니라 슈퍼관리자 행위다.
  // metadata 에는 건수만 남긴다(값·이름 없음).
  await recordAudit({
    organizationId: null,
    action: AuditAction.ORGANIZATION_PURGE,
    actorUid,
    targetType: 'Organization',
    targetId: orgId,
    targetCount: Object.values(deleted).reduce((a, b) => a + b, 0),
    metadata: {
      organizationName: org.name,
      previousStatus: org.status,
      rerun: !!org.purgedAt,
      removedMembers: members.length,
      deleted: { ...deleted },
      externalFailures,
    },
  });

  return { ok: externalFailures.length === 0, removedMembers: members.length, deleted, externalFailures };
}
