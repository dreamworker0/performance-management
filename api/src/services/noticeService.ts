import { prisma } from '../lib/prisma.js';

/**
 * 기관 공지 원본·읽음 기록(2026-12-25).
 *
 * 종에 뜨는 인앱 알림은 받는 사람이 지울 수 있고 최근 20건만 보인다. 공지는 여기 따로 남겨
 * 관리자·팀장은 보낸 공지와 읽은 사람을, 직원은 받은 공지를 다시 볼 수 있게 한다.
 */

const PAGE_SIZE = 20;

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

/** 공지 원본과 받는 사람 명단을 함께 남긴다. 보낸 사람 본인은 명단에서 뺀다. */
export async function createNotice(
  organizationId: string,
  senderUid: string,
  notice: { title: string; message: string },
  memberIds: string[],
) {
  return prisma.orgNotice.create({
    data: {
      organizationId,
      senderUid,
      title: notice.title,
      message: notice.message,
      recipients: {
        createMany: {
          data: memberIds.filter((id) => id !== senderUid).map((userId) => ({ userId, organizationId })),
        },
      },
    },
    select: { id: true },
  });
}

/** 관리자·팀장 — 기관의 모든 공지와 받은·읽은 인원 */
export async function listOrgNotices(organizationId: string, uid: string, cursor?: string) {
  const rows = await prisma.orgNotice.findMany({
    where: { organizationId },
    orderBy: ORDER,
    ...pageArgs(cursor),
    select: {
      id: true, title: true, message: true, createdAt: true,
      sender: { select: { name: true } },
      recipients: { select: { userId: true, readAt: true } },
    },
  });
  return toPage(rows, ({ sender, recipients, ...notice }) => {
    const mine = recipients.find((r) => r.userId === uid);
    return {
      ...notice,
      senderName: sender?.name ?? null,
      unread: !!mine && mine.readAt === null,
      recipientCount: recipients.length,
      readCount: recipients.filter((r) => r.readAt !== null).length,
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

/** 내가 받은 공지를 읽음으로. noticeId 가 없으면 전부. 처음 읽은 시각은 덮어쓰지 않는다. */
export async function markMyNoticesRead(organizationId: string, uid: string, noticeId?: string) {
  await prisma.orgNoticeRecipient.updateMany({
    where: { organizationId, userId: uid, readAt: null, ...(noticeId ? { noticeId } : {}) },
    data: { readAt: new Date() },
  });
}
