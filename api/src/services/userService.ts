import { prisma } from '../lib/prisma.js';

/**
 * 기관 탈퇴(본인)·직원 제거(슈퍼관리자) 공통 처리.
 *
 * 정본인 PostgreSQL의 소속을 비우고, Firestore users/{uid} 미러 문서를 삭제한다.
 * 문서 삭제로 setCustomClaims 트리거가 Claims를 초기화하고, joinOrganization의
 * "이미 기관에 소속" 검사가 풀려 초대 코드 재가입이 가능해진다.
 * status는 active로 되돌린다 — 기관을 떠나면 그 기관 기준 차단은 무의미하다.
 * 생성했던 실적 등 데이터는 이전 기관에 그대로 보존된다(사용자 삭제 아님).
 *
 * Firestore 삭제 실패는 throw한다 — 삼키면 재가입이 막힌 채 성공으로 보인다.
 * (PG를 먼저 갱신하므로 재시도 시 PG는 멱등, Firestore 삭제만 다시 시도된다.)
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

  const { getFirestore } = await import('firebase-admin/firestore');
  await getFirestore().collection('users').doc(uid).delete();
  return true;
}
