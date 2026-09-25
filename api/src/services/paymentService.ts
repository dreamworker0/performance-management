import { prisma } from '../lib/prisma.js';

/**
 * 기관 이용료 결제(routes/payments.ts) 서비스.
 *
 * 라우트는 게이트·파싱·토스 승인 호출·응답만 하고 DB 접근은 여기 모인다.
 * 2026-09-25 라우터 계층 정리에서 옮겼고 쿼리는 무변경이다.
 *
 * organizationId 는 모든 쿼리의 첫 조건이다(절대 규칙 1).
 */

/** 토스 승인 응답을 결제 내역으로 저장한다. */
export async function createPayment(
  organizationId: string,
  uid: string,
  tossData: Record<string, unknown>,
) {
  return prisma.payment.create({
    data: {
      organizationId,
      uid,
      paymentKey: tossData.paymentKey as string,
      orderId: tossData.orderId as string,
      totalAmount: tossData.totalAmount as number,
      method: tossData.method as string,
      status: tossData.status as string,
      requestedAt: tossData.requestedAt
        ? new Date(tossData.requestedAt as string)
        : null,
      approvedAt: tossData.approvedAt
        ? new Date(tossData.approvedAt as string)
        : null,
    },
  });
}

/** 기관 결제 내역 목록. */
export async function listPayments(organizationId: string) {
  // 과다 노출 방지 — 결제 내역 화면이 쓰는 필드만 반환.
  // paymentKey(토스 결제 토큰)·uid(결제자 식별)는 화면에서 쓰지 않으므로 제외.
  return prisma.payment.findMany({
    where: { organizationId },
    select: {
      id: true,
      orderId: true,
      totalAmount: true,
      method: true,
      status: true,
      approvedAt: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'desc' },
  });
}
