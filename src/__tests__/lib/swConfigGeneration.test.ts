// @vitest-environment node
/**
 * generate-sw-config.ts의 fail-closed 동작 검증.
 *
 * public/firebase-messaging-sw.js는 저장소에 커밋돼 있으면서 동시에 prebuild가 생성한다.
 * 과거에는 값이 없으면 `|| ''`로 빈 문자열을 채워, .env 없이 빌드하면 커밋된 설정값이
 * 조용히 비워졌다. 그 상태를 커밋하면 운영에서 FCM 푸시 알림이 죽는다 —
 * 실제로 나갔고(7ee4859) 그 뒤로도 반복됐다.
 *
 * 값이 없으면 파일을 쓰지 않고 즉시 실패해야 한다.
 */
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const scriptPath = resolve(root, 'scripts/generate-sw-config.ts');
const swPath = resolve(root, 'public/firebase-messaging-sw.js');
const envPath = resolve(root, '.env');

// npx 경유로 실행하면 Windows에서 `npx`가 `npx.cmd`라 shell 없이는 spawn ENOENT로 즉시 죽는다.
// 그러면 스크립트를 한 번도 실행하지 않은 채 status !== 0 이 되어 테스트가 우연히 통과한다.
// tsx CLI 경로를 직접 해석해 현재 node 실행 파일로 돌린다 — 플랫폼·PATH에 의존하지 않는다.
const tsxCli = createRequire(import.meta.url).resolve('tsx/cli');

/** 스크립트를 Firebase 환경변수 없이 실행한다. */
function runWithoutFirebaseEnv(): { status: number; stderr: string } {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith('VITE_FIREBASE_')) delete env[key];
  }
  try {
    execFileSync(process.execPath, [tsxCli, scriptPath], {
      env,
      cwd: root,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { status: 0, stderr: '' };
  } catch (err) {
    const e = err as { status?: number | null; stderr?: string; code?: string };
    // 스크립트를 아예 실행하지 못한 경우(ENOENT)는 status·stderr가 비어 검증이 무의미해진다 — 통과시키지 않고 테스트를 깨뜨린다.
    if (e.code === 'ENOENT') {
      throw new Error(
        `스크립트를 실행할 수 없다 (ENOENT): ${process.execPath} ${tsxCli} ${scriptPath}`,
        { cause: err }
      );
    }
    return { status: e.status ?? -1, stderr: e.stderr ?? '' };
  }
}

describe('generate-sw-config — fail-closed', () => {
  // 루트에 .env가 있으면 스크립트가 그 값을 읽어 정상 생성하므로 실패 경로를 만들 수 없다.
  // (CI의 프론트엔드 잡은 단위 테스트를 .env 생성 단계보다 먼저 돌린다)
  const hasEnvFile = existsSync(envPath);

  it.skipIf(hasEnvFile)('Firebase 설정값이 없으면 0이 아닌 종료 코드로 실패한다', () => {
    const { status } = runWithoutFirebaseEnv();
    expect(status).not.toBe(0);
  });

  it.skipIf(hasEnvFile)('실패 시 커밋된 firebase-messaging-sw.js를 건드리지 않는다', () => {
    const before = readFileSync(swPath, 'utf8');
    runWithoutFirebaseEnv();
    const after = readFileSync(swPath, 'utf8');

    expect(after).toBe(before);
    // 빈 값으로 덮이지 않았는지 직접 확인한다 — 이것이 실제로 운영에 나간 실패 모드다.
    expect(after).not.toMatch(/apiKey:\s*''/);
  });

  it.skipIf(hasEnvFile)('누락된 환경변수 이름을 모두 알려준다', () => {
    const { stderr } = runWithoutFirebaseEnv();
    for (const name of [
      'VITE_FIREBASE_API_KEY',
      'VITE_FIREBASE_AUTH_DOMAIN',
      'VITE_FIREBASE_PROJECT_ID',
      'VITE_FIREBASE_STORAGE_BUCKET',
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      'VITE_FIREBASE_APP_ID',
    ]) {
      expect(stderr).toContain(name);
    }
  });
});

describe('generate-sw-config — 계약', () => {
  const script = readFileSync(scriptPath, 'utf8');

  it('빈 문자열 폴백(|| \'\')을 쓰지 않는다', () => {
    // 이 폴백이 곧 fail-open이다. 값이 없으면 채우지 말고 실패해야 한다.
    expect(script).not.toMatch(/process\.env\[?[A-Za-z_'"\].]*\]?\s*\|\|\s*''/);
  });

  it('실패 경로에서 파일을 쓰지 않도록 write보다 먼저 종료한다', () => {
    const exitIdx = script.indexOf('process.exit(1)');
    const writeIdx = script.indexOf('writeFileSync(');
    expect(exitIdx).toBeGreaterThan(-1);
    expect(writeIdx).toBeGreaterThan(-1);
    expect(exitIdx).toBeLessThan(writeIdx);
  });

  it('커밋된 산출물이 빈 설정값을 담고 있지 않다', () => {
    // 실수로 비워진 파일이 커밋되는 것을 CI에서 직접 막는다.
    const sw = readFileSync(swPath, 'utf8');
    expect(sw).not.toMatch(/apiKey:\s*''/);
    expect(sw).not.toMatch(/projectId:\s*''/);
    expect(sw).not.toMatch(/appId:\s*''/);
  });
});
