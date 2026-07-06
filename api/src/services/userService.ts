import { prisma } from '../lib/prisma.js';
import { auth } from '../lib/firebaseAdmin.js';

/**
 * 기관 탈퇴(본인)·직원 제거(슈퍼관리자) 공통 처리.
 *
 * 정본인 PostgreSQL의 소속을 비우고, Custom Claims를 직접 초기화한다
 * (setCustomClaims 트리거 제거 이후 클레임 쓰기는 전부 API가 담당).
 * Firestore users/{uid} 잔존 문서도 삭제한다 — 미러 제거 과도기의 정리이며
 * 문서가 없으면 no-op. status는 active로 되돌린다 — 기관을 떠나면 그 기관
 * 기준 차단은 무의미하다. 생성했던 실적 등 데이터는 이전 기관에 보존된다.
 *
 * 클레임 초기화·Firestore 삭제 실패는 throw한다 — 삼키면 이전 기관 접근
 * 권한(클레임)이 남거나 재가입이 막힌 채 성공으로 보인다.
 * (PG를 먼저 갱신하므로 재시도는 멱등.)
 *
 * @returns 대상 사용자가 없으면 false (호출측에서 404 처리)
 */
export async function removeUserFromOrg(uid: string): Promise<boolean> {
  const existing = await prisma.user.findUnique({ where: { id: uid }, select: { id: true } });
  if (!existing) return false;

  await prisma.user.update({
    where: { id: uid },
    data: { organizationId: null, teamId: null, status: 'active', disabledAt: null },
  });

  await auth.setCustomUserClaims(uid, {});

  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('users').doc(uid).delete();
  return true;
}
