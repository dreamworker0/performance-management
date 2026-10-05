import { prisma } from '../lib/prisma.js';

/**
 * 기관(Organization) 워크플로 서비스 — 정본은 PostgreSQL (2026-07-06 이관).
 *
 * Firestore organizations/{id} 문서는 **서버 유지 미러**다. 미러를 유지하는 이유:
 * Functions의 알림 트리거(notifyNewApplication)·알림톡(sendManualApprovalAlimtalk)·
 * 배치 스케줄러(dailyNightlyBatch, 알림톡·Discord)가 FS 문서를 읽기 때문. API가 모든
 * 쓰기 시점에 미러를 갱신하므로 이들은 무수정으로 동작한다. 미러의 완전 제거는
 * 스케줄러들의 PG 이관과 함께 후속 단계에서 진행한다.
 * (docs/plans/2026-07-06-users-mirror-removal-and-org-workflow-pg.md Phase B)
 */

/** Firestore 미러 갱신 — 문서가 없으면 merge-set으로 생성한다(백필 누락 방어). */
export async function mirrorOrgUpdate(orgId: string, fields: Record<string, unknown>): Promise<void> {
  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('organizations').doc(orgId).set(fields, { merge: true });
}

/**
 * Firestore 기관 문서를 하위 컬렉션까지 지운다 (영구 삭제 시).
 * 상위 문서만 delete() 하면 customHolidays·preRegistered(가입 전 직원의 이름·이메일)·stats
 * 하위 컬렉션이 고아로 남는다 — 2026-10-05 파기 작업에서 recursiveDelete 로 바꿨다.
 * 이미 없으면 아무 일도 하지 않는다(멱등).
 */
export async function mirrorOrgDelete(orgId: string): Promise<void> {
  const { getFirestore } = await import('firebase-admin/firestore');
  const db = getFirestore();
  await db.recursiveDelete(db.collection('organizations').doc(orgId));
}

/** 초대 코드 생성 (6자리 영숫자 대문자) */
export function generateInviteCode(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

/**
 * 초대 코드를 유일하게 발급해 PG에 반영하고 코드를 반환한다.
 * unique 제약 충돌(P2002) 시 재생성으로 재시도한다.
 */
export async function assignUniqueInviteCode(
  orgId: string,
  extraData: Record<string, unknown> = {},
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const inviteCode = generateInviteCode();
    try {
      await prisma.organization.update({
        where: { id: orgId },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: { inviteCode, ...extraData } as any,
      });
      return inviteCode;
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') continue; // 코드 충돌 — 재생성
      throw err;
    }
  }
  throw new Error('초대 코드 발급에 실패했습니다(충돌 반복).');
}
