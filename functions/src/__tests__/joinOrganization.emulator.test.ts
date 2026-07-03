/**
 * joinOrganization 에뮬레이터 통합 테스트
 *
 * Firebase Auth + Firestore 에뮬레이터를 사용하여
 * 초대 코드 기반 기관 가입 로직을 실제 데이터로 검증한다.
 *
 * 예전에는 비즈니스 로직을 이 파일에 복제했으나, 프로덕션 코드와 갈라지는 것을 막기 위해
 * 실제 구현(executeJoinOrganization)을 그대로 호출한다. 아래 래퍼는 에뮬레이터의
 * db·auth를 주입하고 기본 signInProvider만 채워주는 얇은 어댑터다.
 */
import {
    initializeTestApp,
    clearFirestoreData,
    clearAuthUsers,
    getTestFirestore,
} from "./emulator.setup";
import { getAuth } from "firebase-admin/auth";
import { executeJoinOrganization as executeJoinOrganizationCore } from "../joinOrganization";

// 에뮬레이터 setup 먼저 실행 (모듈 로딩 전에 환경변수 설정 필요)
initializeTestApp();

const db = getTestFirestore();
const auth = getAuth();

function executeJoinOrganization(params: {
    uid: string;
    email: string;
    displayName?: string;
    signInProvider?: string;
    code: string;
}) {
    return executeJoinOrganizationCore(db, auth, {
        signInProvider: "google.com",
        ...params,
    });
}

describe("joinOrganization — 에뮬레이터 통합 테스트", () => {
    const TEST_ORG_ID = "test-org-001";
    const TEST_INVITE_CODE = "ABC123";

    beforeEach(async () => {
        await clearFirestoreData();
        await clearAuthUsers();

        // 테스트용 기관 문서 생성
        await db.collection("organizations").doc(TEST_ORG_ID).set({
            name: "테스트 복지관",
            inviteCode: TEST_INVITE_CODE,
            status: "approved",
            createdAt: new Date(),
        });
    });

    afterAll(async () => {
        await clearFirestoreData();
        await clearAuthUsers();
    });

    it("유효한 초대 코드로 가입 성공 — user 문서 생성 + Claims 설정", async () => {
        // Auth 에뮬레이터에 테스트 사용자 생성
        const testUser = await auth.createUser({
            uid: "user-001",
            email: "test@example.com",
            displayName: "홍길동",
        });

        const result = await executeJoinOrganization({
            uid: testUser.uid,
            email: "test@example.com",
            displayName: "홍길동",
            code: TEST_INVITE_CODE,
        });

        expect(result.success).toBe(true);
        expect(result.orgId).toBe(TEST_ORG_ID);
        expect(result.orgName).toBe("테스트 복지관");
        expect(result.role).toBe("admin"); // 첫 번째 가입자 → admin

        // Firestore user 문서 확인
        const userDoc = await db.collection("users").doc("user-001").get();
        expect(userDoc.exists).toBe(true);
        expect(userDoc.data()?.organizationId).toBe(TEST_ORG_ID);
        expect(userDoc.data()?.role).toBe("admin");
        expect(userDoc.data()?.email).toBe("test@example.com");

        // Auth Custom Claims 확인
        const claims = (await auth.getUser("user-001")).customClaims;
        expect(claims).toEqual({ role: "admin", orgId: TEST_ORG_ID });
    });

    it("유효하지 않은 초대 코드 → not-found 에러", async () => {
        await auth.createUser({ uid: "user-002", email: "test2@example.com" });

        await expect(
            executeJoinOrganization({
                uid: "user-002",
                email: "test2@example.com",
                code: "WRONG1",
            })
        ).rejects.toEqual(
            expect.objectContaining({ code: "not-found" })
        );
    });

    it("이미 기관 소속인 사용자 → already-exists 에러", async () => {
        await auth.createUser({ uid: "user-003", email: "test3@example.com" });

        // 이미 기관 소속으로 등록
        await db.collection("users").doc("user-003").set({
            email: "test3@example.com",
            organizationId: "other-org",
            role: "employee",
        });

        await expect(
            executeJoinOrganization({
                uid: "user-003",
                email: "test3@example.com",
                code: TEST_INVITE_CODE,
            })
        ).rejects.toEqual(
            expect.objectContaining({ code: "already-exists" })
        );
    });

    it("admin이 이미 있으면 role은 employee로 설정", async () => {
        // 기존 admin 사용자
        await auth.createUser({ uid: "admin-001", email: "admin@example.com" });
        await db.collection("users").doc("admin-001").set({
            email: "admin@example.com",
            organizationId: TEST_ORG_ID,
            role: "admin",
        });

        // 새 사용자
        await auth.createUser({ uid: "user-004", email: "test4@example.com" });

        const result = await executeJoinOrganization({
            uid: "user-004",
            email: "test4@example.com",
            code: TEST_INVITE_CODE,
        });

        expect(result.role).toBe("employee");

        const userDoc = await db.collection("users").doc("user-004").get();
        expect(userDoc.data()?.role).toBe("employee");
    });

    it("preRegistered 매칭 — 사전 등록된 이름 반영 + preRegistered 문서 삭제", async () => {
        // 사전 등록 문서 생성
        await db
            .collection("organizations")
            .doc(TEST_ORG_ID)
            .collection("preRegistered")
            .doc("pre-001")
            .set({
                email: "prereg@example.com",
                name: "김사전등록",
            });

        await auth.createUser({ uid: "user-005", email: "prereg@example.com" });

        const result = await executeJoinOrganization({
            uid: "user-005",
            email: "prereg@example.com",
            displayName: "구글이름",
            code: TEST_INVITE_CODE,
        });

        expect(result.success).toBe(true);

        // 사전 등록 이름이 우선 적용
        const userDoc = await db.collection("users").doc("user-005").get();
        expect(userDoc.data()?.name).toBe("김사전등록");

        // preRegistered 문서 삭제 확인
        const preRegDoc = await db
            .collection("organizations")
            .doc(TEST_ORG_ID)
            .collection("preRegistered")
            .doc("pre-001")
            .get();
        expect(preRegDoc.exists).toBe(false);
    });
});
