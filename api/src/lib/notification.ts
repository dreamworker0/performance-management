import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import { app } from "./firebaseAdmin.js";
import { prisma } from "./prisma.js";
import { logger } from './logger.js';

const db = getFirestore(app);

interface Notification {
    title: string;
    body: string;
}

interface PushData {
    _link?: string;
    [key: string]: string | undefined;
}

/**
 * 단일 토큰으로 FCM 발송. 만료 토큰은 PG에서 비운다.
 * FCM 토큰의 정본은 PG users.fcmToken (Firestore users 미러 제거, 2026-07-06).
 */
async function sendToToken(uid: string, fcmToken: string, notification: Notification, data: PushData = {}): Promise<void> {
    try {
        // data._link가 있으면 커스텀 URL 사용, 없으면 기본 URL
        const clickUrl = data._link || "https://performance-management-e52ed.web.app";
        // _link는 FCM data payload에서 제거 (fcmOptions에서 사용)
        const { _link, ...restData } = data;

        await getMessaging(app).send({
            token: fcmToken,
            notification,
            data: { ...restData, click_action: clickUrl } as Record<string, string>,
            android: {
                priority: "high",
                notification: {
                    channelId: "default",
                    priority: "high",
                    defaultSound: true,
                    defaultVibrateTimings: true,
                },
            },
            webpush: {
                headers: { Urgency: "high" },
                fcmOptions: { link: clickUrl },
                notification: {
                    requireInteraction: true,
                    vibrate: [200, 100, 200],
                },
            },
        });

        logger.info({ uid, title: notification.title }, '푸시 발송');
    } catch (err: unknown) {
        const error = err as { code?: string; message?: string };
        // 만료된 토큰이면 삭제
        if (error.code === "messaging/registration-token-not-registered") {
            await prisma.user.update({ where: { id: uid }, data: { fcmToken: null } })
                .catch(() => { /* 사용자 삭제 경합 등 — 발송 실패만 기록 */ });
            logger.info({ uid }, '만료된 FCM 토큰 제거');
        } else {
            logger.error({ uid, err: error.message }, '푸시 발송 실패');
        }
    }
}

/**
 * 특정 사용자에게 FCM 푸시 알림 전송
 */
export async function sendPushToUser(uid: string, notification: Notification, data: PushData = {}): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: uid }, select: { fcmToken: true } });
    if (!user?.fcmToken) return;
    await sendToToken(uid, user.fcmToken, notification, data);
}

/**
 * 기관의 활성 멤버 전원에게 FCM 푸시 알림 전송. 발송 대상 수를 반환한다.
 * @param excludeUid 제외할 사용자(보통 발신자 본인)
 */
export async function sendPushToOrgMembers(organizationId: string, notification: Notification, data: PushData = {}, excludeUid?: string): Promise<number> {
    const members = await prisma.user.findMany({
        where: {
            organizationId,
            status: 'active',
            fcmToken: { not: null },
            ...(excludeUid && { id: { not: excludeUid } }),
        },
        select: { id: true, fcmToken: true },
    });
    await Promise.all(members.map((m) => sendToToken(m.id, m.fcmToken as string, notification, data)));
    return members.length;
}

// PG in_app_notifications 칸 길이(schema.prisma InAppNotification)
const TITLE_MAX = 200;
const MESSAGE_MAX = 2000;

/**
 * 앱 내 알림 생성 — 정본은 PG in_app_notifications(2026-10-16, Firestore 종결 A4).
 *
 * 과도기: 화면 전환 PR 이 배포될 때까지 옛 화면은 Firestore notifications 를 실시간 구독한다.
 * 그 사이 알림이 빠지지 않게 Firestore 에도 같이 쓴다 — 화면 전환 PR 에서 Firestore 쪽을 지운다.
 *
 * 기관이 없는 사용자(무소속 상태로 쓴 피드백의 답변 등)는 PG 에 넣지 않는다. 알림 종은
 * 기관 화면에만 있고 /api/notifications 는 기관 단위로 격리돼 어차피 보이지 않는다.
 */
export async function createInAppNotification(targetUid: string, type: string, title: string, message: string, organizationId?: string): Promise<void> {
    await createInAppNotifications([targetUid], type, title, message, organizationId);
}

/** 여러 사람에게 같은 알림 — 기관 공지가 멤버 수만큼 한 건씩 쓰던 것을 한 번에 넣는다. */
export async function createInAppNotifications(targetUids: string[], type: string, title: string, message: string, organizationId?: string): Promise<void> {
    if (targetUids.length === 0) return;
    const createdAt = new Date();

    if (organizationId) {
        await prisma.inAppNotification.createMany({
            data: targetUids.map((targetUid) => ({
                organizationId,
                targetUid,
                type,
                title: title.slice(0, TITLE_MAX),
                message: message.slice(0, MESSAGE_MAX),
                createdAt,
            })),
        });
    }

    // 과도기 Firestore 미러 — 화면 전환 PR 에서 지운다
    await Promise.all(targetUids.map((targetUid) => db.collection("notifications").add({
        targetUid,
        type,
        title,
        message,
        organizationId: organizationId || "",
        read: false,
        createdAt,
    })));
}
