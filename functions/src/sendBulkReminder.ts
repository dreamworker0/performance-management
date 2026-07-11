/**
 * sendBulkReminder — 미활성 기관 일괄 알림톡 발송
 * (D13 준수: index.ts에서 비즈니스 로직 분리)
 */
import { onCall } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { sendReminderAlimtalk } from "./sendAlimtalk";
import { assertSuperAdmin } from "./helpers";

export const sendBulkReminder = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120, enforceAppCheck: false },
    async (request) => {
        // superAdmin 권한 확인 (토큰 클레임 + 최신 클레임 재조회)
        await assertSuperAdmin(request);

        const db = getFirestore();

        // 승인된 기관 조회
        const orgsSnap = await db.collection("organizations")
            .where("status", "==", "approved")
            .get();

        const results: { orgName: string; phone: string; success: boolean; message?: string }[] = [];
        let sentCount = 0;
        let failCount = 0;
        let noPhoneCount = 0;

        for (const orgDoc of orgsSnap.docs) {
            const org = orgDoc.data();

            // 직원 존재 여부 (0명 = 미활성) — users 미러 제거(2026-07-06) 후에는
            // 가입 API가 스탬프하는 firstEmployeeRegisteredAt으로 판별한다.
            if (org.firstEmployeeRegisteredAt) continue; // 직원이 있으면 건너뛰기

            // 전화번호 확인
            const phone = org.applicantPhone || org.phone;
            if (!phone) {
                noPhoneCount++;
                results.push({ orgName: org.name, phone: "-", success: false, message: "전화번호 없음" });
                continue;
            }

            // 알림톡 발송
            const name = org.applicantName || org.name;
            const inviteCode = org.inviteCode || "";

            if (!inviteCode) {
                results.push({ orgName: org.name, phone, success: false, message: "초대코드 없음" });
                failCount++;
                continue;
            }

            const result = await sendReminderAlimtalk(phone, name, org.name, inviteCode);

            if (result.success) {
                sentCount++;
            } else {
                failCount++;
            }

            results.push({
                orgName: org.name,
                phone,
                success: result.success,
                message: result.message,
            });
        }

        console.log(`[BulkReminder] 완료: 성공 ${sentCount}, 실패 ${failCount}, 번호없음 ${noPhoneCount}`);

        return { sentCount, failCount, noPhoneCount, results };
    }
);
