import { getFirestore } from "firebase-admin/firestore";
import { getMessaging } from "firebase-admin/messaging";
import admin from "./firebaseAdmin.js";

const db = getFirestore(admin.app());

interface Notification {
    title: string;
    body: string;
}

interface PushData {
    _link?: string;
    [key: string]: string | undefined;
}

/**
 * 특정 사용자에게 FCM 푸시 알림 전송
 */
export async function sendPushToUser(uid: string, notification: Notification, data: PushData = {}): Promise<void> {
    try {
        const userDoc = await db.collection("users").doc(uid).get();
        if (!userDoc.exists) return;

        const { fcmToken } = userDoc.data() as { fcmToken?: string };
        if (!fcmToken) return;

        // data._link가 있으면 커스텀 URL 사용, 없으면 기본 URL
        const clickUrl = data._link || "https://performance-management-e52ed.web.app";
        // _link는 FCM data payload에서 제거 (fcmOptions에서 사용)
        const { _link, ...restData } = data;

        await getMessaging(admin.app()).send({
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
                fcmOptions: { _link: clickUrl },
                notification: {
                    requireInteraction: true,
                    vibrate: [200, 100, 200],
                },
            },
        });

        console.log(`Push sent to ${uid}: ${notification.title}`);
    } catch (err: unknown) {
        const error = err as { code?: string; message?: string };
        // 만료된 토큰이면 삭제
        if (error.code === "messaging/registration-token-not-registered") {
            await db.collection("users").doc(uid).update({ fcmToken: null });
            console.log(`Expired token removed for ${uid}`);
        } else {
            console.error(`Push failed for ${uid}:`, error.message);
        }
    }
}

/**
 * Firestore 앱 내 알림 생성
 */
export async function createInAppNotification(targetUid: string, type: string, title: string, message: string, organizationId?: string): Promise<void> {
    await db.collection("notifications").add({
        targetUid,
        type,
        title,
        message,
        organizationId: organizationId || "",
        read: false,
        createdAt: new Date(),
    });
}
