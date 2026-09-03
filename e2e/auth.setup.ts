/**
 * E2E 인증 픽스처 — Firebase Auth 에뮬레이터에 테스트 계정을 만들고 ID 토큰을 저장한다.
 *
 * 지금까지 e2e/ 는 전부 비로그인 표면(랜딩·약관·기관신청·a11y)만 덮었다. 실적 입력이라는
 * 제품의 핵심을 한 번도 지나지 않았다(2026-09-03 전수 감사, E2E 3.0/10).
 *
 * ## 왜 storageState가 아니라 토큰인가
 * 앱의 유일한 로그인 경로가 Google 팝업(signInWithPopup)이다. 에뮬레이터 계정 선택
 * 위젯을 자동화하는 방법이 있긴 하지만 위젯 DOM에 의존해 잘 깨진다. 그래서 이 단계는
 * 브라우저 세션을 만들지 않고, 각 역할의 ID 토큰만 발급해 파일로 남긴다.
 * 인증 후 흐름은 그 토큰으로 API를 직접 두드려 검증한다(authenticated-flows.spec.ts).
 * 브라우저 UI 로그인 자동화는 후속 과제다 — e2e/README.md 참고.
 *
 * ## 역할·기관은 DB에서 온다
 * API는 커스텀 클레임이 아니라 PostgreSQL의 User 행에서 role·organizationId를 읽는다
 * (api/src/middleware/auth.ts). 그래서 클레임을 심지 않고, 에뮬레이터 UID를 시드가
 * 만든 UID(api/src/lib/seed.ts)와 일치시키는 것만으로 충분하다.
 */
import { test as setup, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { ACCOUNTS, AUTH_DIR, tokenPath, type SeededAccount } from './support/accounts';

const EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? 'localhost:9099';
/** 에뮬레이터는 어떤 문자열도 API 키로 받는다 — 실제 키가 아니다. */
const EMULATOR_API_KEY = 'fake-api-key';
const EMULATOR_PROJECT = process.env.E2E_FIREBASE_PROJECT ?? 'performance-management-e52ed';
const PASSWORD = 'e2e-password-1234';

/**
 * 에뮬레이터에 계정을 만든다. UID를 지정해야 시드 DB 행과 이어지므로
 * 일반 signUp이 아니라 에뮬레이터 전용 관리 API(Authorization: Bearer owner)를 쓴다.
 */
async function ensureEmulatorUser(account: SeededAccount): Promise<void> {
    const url = `http://${EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/projects/${EMULATOR_PROJECT}/accounts`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
        body: JSON.stringify({
            localId: account.uid,
            email: account.email,
            password: PASSWORD,
            emailVerified: true,
        }),
    });

    // 이미 있으면 그대로 쓴다 — 픽스처는 반복 실행돼도 같은 결과여야 한다.
    if (!res.ok) {
        const body = await res.text();
        if (!/EMAIL_EXISTS|DUPLICATE_LOCAL_ID/i.test(body)) {
            throw new Error(`[auth.setup] 에뮬레이터 계정 생성 실패 (${res.status}): ${body}`);
        }
    }
}

/** 이메일·비밀번호로 로그인해 ID 토큰을 받는다. */
async function signIn(account: SeededAccount): Promise<string> {
    const url = `http://${EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${EMULATOR_API_KEY}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: account.email, password: PASSWORD, returnSecureToken: true }),
    });
    if (!res.ok) {
        throw new Error(`[auth.setup] 로그인 실패 (${res.status}): ${await res.text()}`);
    }
    const body = (await res.json()) as { idToken: string; localId: string };

    // UID가 어긋나면 API가 404(등록되지 않은 사용자)를 내며, 원인을 쫓기 어렵다.
    if (body.localId !== account.uid) {
        throw new Error(
            `[auth.setup] UID 불일치: 기대 ${account.uid}, 실제 ${body.localId}. ` +
            `에뮬레이터에 같은 이메일의 다른 계정이 남아 있을 수 있다 — 에뮬레이터를 재시작하라.`,
        );
    }
    return body.idToken;
}

setup('E2E 계정 준비', async () => {
    setup.skip(!process.env.E2E_API_BASE, 'E2E_API_BASE 미설정 — 인증 시나리오를 건너뛴다');

    mkdirSync(AUTH_DIR, { recursive: true });

    for (const account of ACCOUNTS) {
        await ensureEmulatorUser(account);
        const idToken = await signIn(account);
        expect(idToken, `${account.label} 토큰 발급`).toBeTruthy();
        writeFileSync(tokenPath(account.label), idToken, 'utf8');
    }
});
