/**
 * notifyNewApplication — 기관 신청 시 슈퍼관리자에게 이메일 알림 및 디스코드 알림
 */
import { onDocumentWritten } from "firebase-functions/v2/firestore";
import * as nodemailer from "nodemailer";
import { sendDiscordAlert } from "./discord";
// 마스킹 헬퍼는 알림톡 로그 마스킹용으로 먼저 만들어진 것을 그대로 재사용한다.
import { maskPhone, maskName, sendApprovalAlimtalk } from "./sendAlimtalk";
import { sendApprovalEmailServer, sendRejectionEmail } from "./verifyHelpers";
import { escapeHtml } from "./escapeHtml";

/** 슈퍼관리자 신청 관리 페이지 — 평문 연락처 대신 이 링크로 유도한다. */
const APPLICATIONS_URL = "https://performance-management-e52ed.web.app/super-admin/applications";

/**
 * 이메일 마스킹 — 도메인은 기관 식별에 필요하므로 남기고 로컬 파트만 가린다.
 * 예) worker@example.or.kr → wo****@example.or.kr
 */
export function maskEmail(email: string): string {
    const at = email.indexOf("@");
    if (at < 1) return "***";
    const local = email.slice(0, at);
    const domain = email.slice(at);
    const head = local.slice(0, Math.min(2, local.length));
    return `${head}${"*".repeat(Math.max(local.length - head.length, 1))}${domain}`;
}

function createTransporter() {
    return nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: process.env.GMAIL_USER,
            pass: process.env.GMAIL_APP_PASSWORD,
        },
    });
}

export const notifyNewApplication = onDocumentWritten(
    "organizations/{orgId}",
    async (event) => {
        const before = event.data?.before.data();
        const after = event.data?.after.data();
        
        if (!after) return; // 데이터가 완전히 삭제된 경우 무시

        const orgId = event.params.orgId;
        const orgName = (after.name as string) || "이름 없음";
        // 값이 없을 때 "이름 없음" 같은 문자열을 마스킹에 넣으면 미입력인지 가려진 건지
        // 구분이 안 되므로, 원본은 빈 문자열로 두고 표시 시점에 분기한다.
        const applicantName = (after.applicantName as string) || "";
        const orgEmail = (after.applicantEmail as string) || "";
        const orgPhone = (after.applicantPhone as string) || "";

        // Discord는 국외 외부 서비스이므로 평문 개인정보를 보내지 않는다.
        // 전체 값이 필요하면 아래 신청 관리 페이지에서 확인한다.
        const maskedName = applicantName ? maskName(applicantName) : "미입력";
        const maskedPhone = orgPhone ? maskPhone(orgPhone) : "미입력";
        const maskedEmail = orgEmail ? maskEmail(orgEmail) : "미입력";

        const isNewApplication = (!before && after.status === "pending") || (before?.status !== "pending" && after.status === "pending");
        const isRejected = before?.status !== "rejected" && after.status === "rejected";
        const isApproved = before?.status !== "approved" && after.status === "approved";

        // 1. 신규 기관 신청
        if (isNewApplication) {
            // 디스코드 알림
            await sendDiscordAlert({
                title: `🏢 🆕 새 기관 신청 접수`,
                description: `**${orgName}** (신청자: ${maskedName}) 기관이 사용 신청을 했습니다.\n`
                    + `연락처·이메일 전체는 신청 관리 페이지에서 확인해주세요.\n${APPLICATIONS_URL}`,
                color: 3447003, // 파란색 계열
                fields: [
                    { name: "신청자 연락처", value: maskedPhone, inline: true },
                    { name: "기관 이메일", value: maskedEmail, inline: true }
                ]
            }).catch(e => console.error("Discord alert error:", e));

            // 기존 이메일 알림 로직
            if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
                console.error("GMAIL_USER 또는 GMAIL_APP_PASSWORD 환경변수가 설정되지 않았습니다.");
                return;
            }
            const adminEmail = process.env.ADMIN_NOTIFY_EMAIL;
            if (!adminEmail) {
                console.error("ADMIN_NOTIFY_EMAIL 환경변수가 설정되지 않아 관리자 알림 이메일을 건너뜁니다.");
                return;
            }

            const appliedAt = after.createdAt
                ? new Date((after.createdAt as { seconds: number }).seconds * 1000).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
                : new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });

            // 신청서는 로그인 없이 누구나 낸다 — HTML 에 넣는 값은 전부 이스케이프한다.
            const safeOrgName = escapeHtml(orgName);
            const safeApplicantName = escapeHtml(applicantName || "이름 없음");
            const safeOrgEmail = escapeHtml(orgEmail || "이메일 없음");
            const safeOrgPhone = escapeHtml(orgPhone || "전화번호 없음");

            const mailOptions = {
                from: `"실적관리 프로그램" <${process.env.GMAIL_USER}>`,
                to: adminEmail,
                subject: `[실적관리 프로그램] 새 기관 신청: ${orgName}`,
                html: `
                    <div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                        <div style="background: linear-gradient(135deg, #3B82F6, #2563EB); color: white; padding: 24px; border-radius: 12px 12px 0 0;">
                            <h2 style="margin: 0; font-size: 20px;">🏢 새 기관 신청이 접수되었습니다</h2>
                        </div>
                        <div style="background: #F8FAFC; padding: 24px; border: 1px solid #E2E8F0; border-top: none; border-radius: 0 0 12px 12px;">
                            <table style="width: 100%; border-collapse: collapse;">
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B; width: 100px;">기관명</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; font-weight: 600; color: #1E293B;">${safeOrgName}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">신청자</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${safeApplicantName}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">이메일</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${safeOrgEmail}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #64748B;">연락처</td>
                                    <td style="padding: 12px 0; border-bottom: 1px solid #E2E8F0; color: #1E293B;">${safeOrgPhone}</td>
                                </tr>
                                <tr>
                                    <td style="padding: 12px 0; color: #64748B;">신청일시</td>
                                    <td style="padding: 12px 0; color: #1E293B;">${appliedAt}</td>
                                </tr>
                            </table>
                            <div style="margin-top: 20px; text-align: center;">
                                <a href="${APPLICATIONS_URL}"
                                   style="display: inline-block; background: #3B82F6; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600;">
                                    신청 관리 페이지로 이동
                                </a>
                            </div>
                        </div>
                        <p style="text-align: center; color: #94A3B8; font-size: 12px; margin-top: 16px;">
                            이 메일은 실적관리 프로그램에서 자동 발송되었습니다.
                        </p>
                    </div>
                `,
            };

            try {
                const transporter = createTransporter();
                await transporter.sendMail(mailOptions);
                console.log(`신청 알림 이메일 전송 완료: org=${orgId}, name=${orgName}, to=${adminEmail}`);
            } catch (err: unknown) {
                console.error("신청 알림 이메일 전송 실패:", (err as Error).message);
            }
        } 
        
        // 2. 기관 승인 보류(거절) 알림
        else if (isRejected) {
            // (autoVerifyDocument.ts 등의 AI 검증 사유 혹은 관리자의 수동 입력 사유)
            const aiDetail = after.aiVerifyDetail as Record<string, any>;
            let reason = aiDetail?.reason || "알수없는 사유 또는 수동 반려";
            
            await sendDiscordAlert({
                title: `⛔ 🏢 기관 신청 보류(거절)`,
                description: `**${orgName}** 기관의 가입 신청이 보류되었습니다.\n\n**사유**: ${reason}`,
                color: 15158332, // 빨간색 계열
                fields: [
                    { name: "신청자", value: maskedName, inline: true }
                ]
            }).catch(e => console.error("Discord alert error:", e));

            // 자동 심사(Cloud Run applicationAutoVerifyService)가 거절한 건만 신청자에게 메일을 보낸다.
            // 수동 거절은 슈퍼관리자 화면이 직접 보낸다(autoRejected=false).
            if (after.autoRejected === true && orgEmail) {
                await sendRejectionEmail(orgEmail, orgName, reason);
            }
        }

        // 3. 기관 승인 완료 알림
        else if (isApproved) {
            await sendDiscordAlert({
                title: `🎉 🏢 기관 가입 승인 완료`,
                description: `**${orgName}** 기관이 성공적으로 계정을 발급받았습니다.`,
                color: 5763719, // 녹색 계열 (Success)
                fields: [
                    { name: "신청자", value: maskedName, inline: true }
                ]
            }).catch(e => console.error("Discord alert error:", e));

            // 자동 승인 건은 여기서 승인 메일·알림톡을 보낸다. 알림톡 프록시·Gmail 비밀값이
            // Functions에만 있어서다. 수동 승인은 화면이 직접 보내므로 autoApproved=false로 온다.
            const inviteCode = (after.inviteCode as string) || "";
            if (after.autoApproved === true && inviteCode) {
                if (orgEmail) {
                    await sendApprovalEmailServer(orgEmail, orgName, inviteCode, applicantName || undefined);
                }
                if (orgPhone) {
                    const result = await sendApprovalAlimtalk(orgPhone, applicantName || orgName, orgName, inviteCode);
                    if (!result.success) {
                        console.error(`[AutoApprove] 알림톡 발송 실패: org=${orgId}, ${result.message ?? ""}`);
                    }
                }
            }
        }
    }
);
