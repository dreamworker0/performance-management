/**
 * joinOrganization — 초대 코드로 기관 가입 (onCall)
 *
 * 클라이언트에서 직접 Firestore를 조작하면 신규 사용자(Custom Claims 없음)가
 * 보안 규칙에 막히므로, Admin SDK로 서버사이드에서 처리한다.
 */
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { checkRateLimitByUid } from "./rateLimit";
import { RATE_LIMITS } from "./constants";

export interface JoinOrganizationParams {
    uid: string;
    email?: string | null;
    displayName?: string;
    signInProvider?: string;
    code?: string;
}

export interface JoinOrganizationResult {
    success: true;
    orgId: string;
    orgName: string;
    role: string;
}

/** setCustomUserClaims만 필요로 하는 최소 Auth 인터페이스(테스트 주입 용이) */
interface AuthClaimsSetter {
    setCustomUserClaims(uid: string, claims: object): Promise<void>;
}

/**
 * 초대 코드 기반 기관 가입의 핵심 비즈니스 로직.
 * onCall 래퍼(인증·rate limit)와 분리해 에뮬레이터 통합 테스트가 실제 구현을
 * 그대로 검증할 수 있도록 한다. 검증 실패 시 HttpsError를 throw한다.
 */
export async function executeJoinOrganization(
    database: Firestore,
    authClient: AuthClaimsSetter,
    params: JoinOrganizationParams,
): Promise<JoinOrganizationResult> {
    const { uid, email, displayName = "", signInProvider = "" } = params;

    // 1. 인증 확인
    if (!uid) {
        throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    }

    // 익명 사용자 차단
    if (signInProvider === "anonymous" || !email) {
        throw new HttpsError(
            "failed-precondition",
            "Google 계정으로 로그인 후 다시 시도해주세요."
        );
    }

    // 2. 파라미터 검증
    const { code } = params;
    if (!code || code.length < 5 || code.length > 20) {
        throw new HttpsError(
            "invalid-argument",
            "5~20자리의 초대 코드를 입력해주세요."
        );
    }

    const upperCode = code.toUpperCase();
    // 아래 본문은 기존 db.* 호출을 그대로 유지하기 위해 주입받은 database를 db로 alias.
    const db = database;

    try {
            // 3. 초대 코드로 기관 검색
            const orgSnap = await db
                .collection("organizations")
                .where("inviteCode", "==", upperCode)
                .where("status", "==", "approved")
                .limit(1)
                .get();

            if (orgSnap.empty) {
                throw new HttpsError(
                    "not-found",
                    "유효하지 않은 초대 코드입니다."
                );
            }

            const orgDoc = orgSnap.docs[0];
            const orgId = orgDoc.id;
            const orgData = orgDoc.data();

            // 4. 이미 가입된 사용자인지 확인
            const existingUser = await db
                .collection("users")
                .doc(uid)
                .get();

            const existingOrgId = existingUser.data()?.organizationId;
            if (existingUser.exists && existingOrgId) {
                // 같은 기관에 이미 가입돼 있으면 idempotent하게 성공 응답.
                // (직전 호출에서 Firestore 쓰기는 끝났지만 Postgres registerUser가 실패한 경우 등)
                if (existingOrgId === orgId) {
                    const data = existingUser.data() ?? {};
                    return {
                        success: true,
                        orgId,
                        orgName: orgData.name || "",
                        role: data.role || "employee",
                    };
                }
                throw new HttpsError(
                    "already-exists",
                    "이미 기관에 소속되어 있습니다."
                );
            }

            // 5. 기존 멤버 목록에서 이메일 매칭 (이름 가져오기)
            const membersSnap = await db
                .collection("users")
                .where("organizationId", "==", orgId)
                .get();

            const matchedMember = membersSnap.docs.find(
                (d) => d.data().email === email
            );

            // 6. preRegistered 서브컬렉션에서 이메일 매칭
            let preRegName = "";
            let preRegDocId = "";
            let preRegTeamId = "";
            const preRegSnap = await db
                .collection("organizations")
                .doc(orgId)
                .collection("preRegistered")
                .where("email", "==", email.toLowerCase())
                .get();

            if (!preRegSnap.empty) {
                const preRegDoc = preRegSnap.docs[0];
                preRegName = preRegDoc.data().name || "";
                preRegDocId = preRegDoc.id;
                preRegTeamId = preRegDoc.data().teamId || "";
            }

            // 7. admin 존재 여부 확인
            // superAdmin 은 시스템 전체 관리자이지만 기관에 organizationId 로 묶여 있다면
            // 사실상 admin 권한 이상이므로 admin 카운트로 함께 본다.
            // 이렇게 하지 않으면 superAdmin 만 있는 기관의 두 번째 가입자가
            // 의도치 않게 admin 으로 자동 부여된다.
            const hasAdmin = membersSnap.docs.some((d) => {
                const r = d.data().role;
                return r === "admin" || r === "superAdmin";
            });
            const role = hasAdmin ? "employee" : "admin";

            // 8. 사용자 문서 생성
            const finalName =
                matchedMember?.data().name || preRegName || displayName || "";

            await db
                .collection("users")
                .doc(uid)
                .set({
                    email,
                    name: finalName,
                    role,
                    organizationId: orgId,
                    teamId: preRegTeamId || null,
                    phone: "",
                    createdAt: new Date(),
                });

            // Claims를 즉시 설정 (onDocumentWritten 트리거 대기 없이)
            // → 클라이언트의 getIdToken(true)에서 최신 Claims를 받을 수 있도록
            await authClient.setCustomUserClaims(uid, { role, orgId });

            // 9. 매칭된 preRegistered 문서 삭제
            if (preRegDocId) {
                try {
                    await db
                        .collection("organizations")
                        .doc(orgId)
                        .collection("preRegistered")
                        .doc(preRegDocId)
                        .delete();
                } catch (err) {
                    console.warn("사전 등록 문서 삭제 실패:", err);
                }
            }

            console.log(
                `[joinOrganization] 가입 완료: uid=${uid}, orgId=${orgId}, role=${role}`
            );

            return {
                success: true,
                orgId,
                orgName: orgData.name || "",
                role,
            };
        } catch (err: unknown) {
            // HttpsError는 그대로 throw
            if (err instanceof HttpsError) throw err;

            console.error("[joinOrganization] 처리 실패:", err);
            throw new HttpsError(
                "internal",
                "기관 가입 처리에 실패했습니다. 다시 시도해주세요."
            );
        }
}

export const joinOrganization = onCall(
    {
        region: "asia-northeast3",
        enforceAppCheck: false,
        cors: true,
    },
    async (request) => {
        // 1. 인증 확인 (핸들러 레벨 — rate limit에 uid 필요)
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;

        // Rate Limiting: 사용자당 시간당 5회 (브루트포스 방지)
        await checkRateLimitByUid(
            "joinOrganization",
            uid,
            RATE_LIMITS.joinOrganization.max,
            RATE_LIMITS.joinOrganization.windowSec,
        );

        const { getAuth } = await import("firebase-admin/auth");
        const { code } = (request.data ?? {}) as { code?: string };

        // 앱 초기화 이후 시점(핸들러 호출 시)에 지연 획득 — 모듈 import를 사이드이펙트 없이 유지
        return executeJoinOrganization(getFirestore(), getAuth(), {
            uid,
            email: request.auth.token.email,
            displayName: request.auth.token.name || "",
            signInProvider: request.auth.token.firebase?.sign_in_provider || "",
            code,
        });
    }
);
