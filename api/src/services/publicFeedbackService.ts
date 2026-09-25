import { prisma } from '../lib/prisma.js';

/**
 * 비로그인 공개 문의 접수(routes/publicFeedbacks.ts) 서비스.
 *
 * 라우트는 레이트리밋·파싱·호출·응답(Discord 알림 포함)만 하고 DB 접근은 여기 모인다.
 * 2026-09-25 라우터 계층 정리에서 옮겼고 쿼리는 무변경이다.
 *
 * feedbackService.ts 에 넣지 않은 이유: 그 파일은 orgIsolation.test.ts 의 SUPER_ADMIN_ONLY
 * 파일 단위 면제 대상이고, 면제 사유가 "호출자가 routes/feedbacks.ts 하나뿐"이다.
 * 공개(비인증) 경로를 호출자로 더하면 사유가 틀린 문장이 되고, 면제 파일의 범위가
 * 넓어진다. 여기 있는 create 는 격리 검사 대상 연산이 아니라 면제 없이 통과한다.
 *
 * 비로그인 접수라 기관이 없다 — organizationId 는 null 로 저장한다(슈퍼관리자만 본다).
 */
export async function createPublicFeedback(input: {
  userName: string;
  userEmail: string;
  message: string;
}) {
  return prisma.feedback.create({
    data: {
      organizationId: null,
      organizationName: null,
      authorUid: 'public-inquiry',
      authorName: input.userName,
      authorEmail: input.userEmail,
      content: input.message,
      status: 'unread',
      imageUrls: [],
    },
  });
}
