import { prisma } from '../lib/prisma.js';

/**
 * 기관 공지 원본·읽음 기록(2026-12-25).
 *
 * 종에 뜨는 인앱 알림은 받는 사람이 지울 수 있고 최근 20건만 보인다. 공지는 여기 따로 남겨
 * 관리자·팀장은 보낸 공지와 읽은 사람을, 직원은 받은 공지를 다시 볼 수 있게 한다.
 */

const PAGE_SIZE = 20;
/** 알림 종이 보여 주는 건수 — notificationService.listMyNotifications 의 기본값과 같다 */
const BELL_SIZE = 20;

/** 최신순 + id 로 순서를 고정한다 — 같은 시각의 공지가 쪽 경계에서 빠지거나 겹치지 않게. */
const ORDER = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Array<Record<string, 'desc'>>;

function pageArgs(cursor?: string) {
  return { take: PAGE_SIZE + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
}

function toPage<R extends { id: string }, T>(rows: R[], map: (row: R) => T) {
  const items = rows.slice(0, PAGE_SIZE);
  return {
    items: items.map(map),
    nextCursor: rows.length > PAGE_SIZE ? items[items.length - 1]!.id : null,
  };
}

/** 공지 원본과 받는 사람 명단을 함께 남긴다. 보낸 사람 본인은 호출자가 명단에서 뺀다. */
export async function createNotice(
  organizationId: string,
  senderUid: string | null,
  notice: { title: string; message: string },
  recipientIds: string[],
) {
  return prisma.orgNotice.create({
    data: {
      organizationId,
      senderUid,
      title: notice.title,
      message: notice.message,
      recipients: {
        createMany: {
          data: recipientIds.map((userId) => ({ userId, organizationId })),
        },
      },
    },
    select: { id: true },
  });
}

/** 발송에 실패한 공지를 거둔다. 받는 사람 명단은 CASCADE 로 함께 지워진다. */
export async function deleteNotice(organizationId: string, noticeId: string) {
  await prisma.orgNotice.deleteMany({ where: { id: noticeId, organizationId } });
}

/** 공지를 보낼 때 알림은 원본 바로 뒤에 저장된다 — 이 시간 안의 같은 글만 그 공지의 알림으로 본다. */
const BELL_COPY_BEFORE_MS = 5_000;
const BELL_COPY_AFTER_MS = 60_000;

/**
 * 보낸 공지를 지운다 — 원본·읽음 기록과 함께 알림 종에 남은 것까지.
 * onlySenderUid 를 주면 그 사람이 보낸 공지만 지운다(팀장).
 *
 * 인앱 알림에는 공지 id 가 없다. 기관·유형·제목·글·보낸 시각이 모두 맞는 것만 고른다.
 */
export async function deleteSentNotice(organizationId: string, noticeId: string, onlySenderUid?: string) {
  const notice = await prisma.orgNotice.findFirst({
    where: { id: noticeId, organizationId },
    select: { senderUid: true, title: true, message: true, createdAt: true, _count: { select: { recipients: true } } },
  });
  if (!notice) throw { status: 404, message: '공지를 찾을 수 없습니다.' };
  if (onlySenderUid !== undefined && notice.senderUid !== onlySenderUid) {
    throw { status: 403, message: '본인이 보낸 공지만 삭제할 수 있습니다.' };
  }

  const sentAt = notice.createdAt.getTime();
  const bellCopies = {
    type: 'admin_notice',
    title: notice.title,
    createdAt: { gte: new Date(sentAt - BELL_COPY_BEFORE_MS), lte: new Date(sentAt + BELL_COPY_AFTER_MS) },
  };
  // 알림에는 "보낸 사람: 내용" 으로 저장된다. DB 의 endsWith(LIKE)는 글 속의 % _ \ 를 기호로
  // 읽으므로, 후보 글을 받아 여기서 견주고 정확히 같은 글만 지운다.
  const candidates = await prisma.inAppNotification.findMany({
    where: { organizationId, ...bellCopies }, distinct: ['message'], select: { message: true },
  });
  const messages = candidates.map((c) => c.message).filter((m) => m.endsWith(`: ${notice.message}`));

  const [, deleted] = await prisma.$transaction([
    prisma.inAppNotification.deleteMany({ where: { organizationId, ...bellCopies, message: { in: messages } } }),
    prisma.orgNotice.deleteMany({ where: { id: noticeId, organizationId } }),
  ]);
  // 그 사이 다른 사람이 먼저 지웠다 — 감사 로그에 두 번 남기지 않는다.
  if (deleted.count === 0) throw { status: 404, message: '공지를 찾을 수 없습니다.' };

  return { sentAt: notice.createdAt, senderUid: notice.senderUid, recipientCount: notice._count.recipients };
}

/** 관리자·팀장 — 기관의 모든 공지와 받은·읽은 인원 */
export async function listOrgNotices(organizationId: string, uid: string, cursor?: string) {
  const rows = await prisma.orgNotice.findMany({
    where: { organizationId },
    orderBy: ORDER,
    ...pageArgs(cursor),
    select: {
      id: true, title: true, message: true, createdAt: true, senderUid: true,
      sender: { select: { name: true } },
      recipients: { select: { userId: true, readAt: true } },
    },
  });
  return toPage(rows, ({ sender, senderUid, recipients, ...notice }) => {
    const mine = recipients.find((r) => r.userId === uid);
    return {
      ...notice,
      senderName: sender?.name ?? null,
      unread: !!mine && mine.readAt === null,
      recipientCount: recipients.length,
      readCount: recipients.filter((r) => r.readAt !== null).length,
      // 내가 보낸 공지 — 팀장은 이것만 지울 수 있다
      ...(senderUid === uid && { sentByMe: true }),
    };
  });
}

/** 직원 — 본인이 받은 공지만. 다른 사람의 읽음 정보는 주지 않는다. */
export async function listMyNotices(organizationId: string, uid: string, cursor?: string) {
  const rows = await prisma.orgNotice.findMany({
    where: { organizationId, OR: [{ recipients: { some: { userId: uid } } }, { senderUid: uid }] },
    orderBy: ORDER,
    ...pageArgs(cursor),
    select: {
      id: true, title: true, message: true, createdAt: true,
      sender: { select: { name: true } },
      recipients: { where: { userId: uid }, select: { readAt: true } },
    },
  });
  return toPage(rows, ({ sender, recipients, ...notice }) => ({
    ...notice,
    senderName: sender?.name ?? null,
    unread: recipients.length > 0 && recipients[0]!.readAt === null,
  }));
}

/** 공지를 받은 사람과 읽은 시각 — 이름순 */
export async function listNoticeReaders(organizationId: string, noticeId: string) {
  const notice = await prisma.orgNotice.findFirst({
    where: { id: noticeId, organizationId },
    select: { id: true },
  });
  if (!notice) throw { status: 404, message: '공지를 찾을 수 없습니다.' };

  const rows = await prisma.orgNoticeRecipient.findMany({
    where: { noticeId, organizationId },
    orderBy: { user: { name: 'asc' } },
    select: { userId: true, readAt: true, user: { select: { name: true } } },
  });
  return rows.map((r) => ({ userId: r.userId, name: r.user.name, readAt: r.readAt }));
}

/** 내가 받은 공지 하나를 읽음으로. 처음 읽은 시각은 덮어쓰지 않는다. */
export async function markMyNoticeRead(organizationId: string, uid: string, noticeId: string) {
  await prisma.orgNoticeRecipient.updateMany({
    where: { organizationId, userId: uid, readAt: null, noticeId },
    data: { readAt: new Date() },
  });
}

/**
 * 종을 열었을 때 — 종에 보이는 만큼(최근 20건)만 읽음으로.
 * 오래 쉬다 온 직원의 밀린 공지까지 전부 읽음으로 잡으면 "누가 읽었는지"가 틀어진다.
 */
export async function markMyRecentNoticesRead(organizationId: string, uid: string) {
  const recent = await prisma.orgNoticeRecipient.findMany({
    where: { organizationId, userId: uid },
    orderBy: { notice: { createdAt: 'desc' } },
    take: BELL_SIZE,
    select: { noticeId: true, readAt: true },
  });
  const unread = recent.filter((r) => r.readAt === null).map((r) => r.noticeId);
  if (unread.length === 0) return;
  await prisma.orgNoticeRecipient.updateMany({
    where: { organizationId, userId: uid, readAt: null, noticeId: { in: unread } },
    data: { readAt: new Date() },
  });
}
