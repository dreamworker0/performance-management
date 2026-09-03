/**
 * E2E 계정·토큰 공용 정의.
 *
 * Playwright는 테스트 파일끼리 import하는 것을 막으므로(auth.setup.ts ↔ spec),
 * 양쪽이 함께 쓰는 것은 여기에 둔다. 이 파일은 테스트 파일이 아니다.
 */
import { readFileSync, existsSync } from 'node:fs';

export const AUTH_DIR = 'e2e/.auth';

export type AccountLabel = 'admin' | 'employee' | 'nutritionist';

export interface SeededAccount {
    /** api/src/lib/seed.ts가 같은 UID로 User 행을 만든다. */
    uid: string;
    email: string;
    label: AccountLabel;
}

export const ACCOUNTS: SeededAccount[] = [
    { uid: 'e2e-admin-uid', email: 'e2e-admin@example.com', label: 'admin' },
    { uid: 'e2e-employee-uid', email: 'e2e-employee@example.com', label: 'employee' },
    { uid: 'e2e-nutritionist-uid', email: 'e2e-nutritionist@example.com', label: 'nutritionist' },
];

export const tokenPath = (label: AccountLabel) => `${AUTH_DIR}/${label}.token`;

/** 저장된 토큰을 읽는다. 없으면 setup 프로젝트가 돌지 않은 것이다. */
export function readToken(label: AccountLabel): string {
    const file = tokenPath(label);
    if (!existsSync(file)) {
        throw new Error(`[e2e] ${file} 없음 — auth.setup 프로젝트가 먼저 돌아야 한다.`);
    }
    return readFileSync(file, 'utf8').trim();
}
