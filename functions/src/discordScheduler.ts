import { onSchedule } from "firebase-functions/v2/scheduler";
import { getFirestore } from "firebase-admin/firestore";
import { sendDiscordAlert } from "./discord";
import { recordHeartbeat } from "./helpers";

export const scheduledDiscordBriefing = onSchedule(
    {
        schedule: "0 9 * * *", // 매일 오전 9시 (KST 설정은 아래 로직에서 UTC-KST offset으로 커버하거나 파라미터로 지정)
        timeZone: "Asia/Seoul",
        retryCount: 0,
    },
    async (event) => {
        const db = getFirestore();
        const now = new Date();
        const kstNow = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        const dayOfWeek = kstNow.getUTCDay(); // 0: Sunday, 1: Monday...

        // --- 1. 매일: 가입 후 3일 경과 & 미작성 기관 체크 ---
        const threeDaysAgo = new Date();
        threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);
        const fourDaysAgo = new Date();
        fourDaysAgo.setDate(fourDaysAgo.getDate() - 4);

        const inactiveSnap = await db.collection("organizations")
            .where("status", "==", "approved")
            .where("createdAt", "<=", threeDaysAgo)
            .where("createdAt", ">", fourDaysAgo)
            .get();

        if (!inactiveSnap.empty) {
            let inactiveListText = "";
            let inactiveCount = 0;

            for (const doc of inactiveSnap.docs) {
                const org = doc.data();
                // 직원 존재 여부 — users 미러 제거(2026-07-06) 후에는 가입 API가
                // 스탬프하는 firstEmployeeRegisteredAt 필드로 판별한다.
                if (!org.firstEmployeeRegisteredAt) {
                    inactiveCount++;
                    inactiveListText += `• **${org.name || "이름없음"}** (가입일: ${new Date(org.createdAt?.seconds * 1000).toLocaleDateString()})\n`;
                }
            }

            if (inactiveCount > 0) {
                await sendDiscordAlert({
                    title: `⚠️ 가입 후 3일 경과 비활성 기관 (${inactiveCount}곳)`,
                    description: `다음 기관들은 인증 완료 후 3일이 지났으나 직원을 1명도 등록하지 않았습니다.\n온보딩 지원 스탭의 팔로업이 필요합니다.\n\n${inactiveListText}`,
                    color: 16753920, // 주황색
                }).catch(e => console.error("Discord alert error:", e));
            }
        }

        // --- 2. 주간 브리핑 (월요일 오전 9시에만 실행) ---
        if (dayOfWeek === 1) { // 1 = 월요일
            const sevenDaysAgo = new Date();
            sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

            // 주간 신규 가입 기관수 — organizations 문서는 API가 유지하는 서버 미러라
            // 여기서 세는 값이 PG와 일치한다.
            const newOrgsAgg = await db.collection("organizations")
                .where("createdAt", ">=", sevenDaysAgo)
                .count()
                .get();
            const newOrgsCount = newOrgsAgg.data().count;

            // 고객 의견 수는 여기서 셀 수 없다.
            // 피드백 정본은 PostgreSQL Feedback 으로 이관됐고 Firestore feedbacks 는
            // 2026-08-22에 전면 차단됐다. 그런데 Admin SDK 는 rules 를 우회하므로
            // 이 함수는 에러 없이 **매주 0 건을 보내고 있었다**(2026-09-12 W6 조사에서 발견).
            // Functions 런타임에는 Prisma 가 없고, /api 를 부르려면 슈퍼관리자 토큰이
            // 필요하다 — 둘 다 이 수정의 범위를 넘는다. 틀린 숫자를 내보내느니 빼 둔다.
            // 지표는 브리핑 자체가 Cloud Run 으로 옮겨질 때 되살린다
            // (docs/plans/2026-09-12-firestore-exit-plan.md 트랙 B1).
            await sendDiscordAlert({
                title: `📊 실적관리 프로그램 주간 리포트`,
                description: `이번주 한 주를 시작하며, 지난 7일간의 서비스 운영 지표를 공유합니다.`,
                color: 10181046, // 보라색 / Indigo
                fields: [
                    { name: "✨ 신규 가입 기관", value: `${newOrgsCount} 곳`, inline: true }
                ]
            }).catch(e => console.error("Discord alert error:", e));
        }

        await recordHeartbeat("discordBriefing");
    }
);
