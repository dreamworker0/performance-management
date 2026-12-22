// @vitest-environment node
/**
 * .claude/hooks/ 4종(블록시크릿·배포게이트·fetch 감지·라우터 Prisma import 감지)의 계약 테스트.
 *
 * 세 훅 모두 정규식 기반이라 조용히 무력화되기 쉽다 — 따옴표 스트리핑이 깨지면
 * 배포 게이트가 커밋 메시지에 오탐하고, NOT_A_SECRET 목록이 깨지면 placeholder를
 * 시크릿으로 차단한다. 여기서 stdin JSON 픽스처로 실제 프로세스를 실행해
 * deny/allow 계약을 고정한다.
 *
 * 시크릿 모양 픽스처는 런타임에 조립한다 — 이 파일 자체가 block-secrets 훅의
 * 검사 대상이라, 평문 literal로 쓰면 훅이 테스트 파일 저장을 차단한다(정상 동작).
 */
import { describe, it, expect, afterAll } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));

// 런타임 조립 픽스처 (소스에 시크릿 패턴이 통째로 등장하지 않게 분할)
const PEM_BLOCK = ['-----BEGIN PRIVATE', 'KEY-----\nMIIEvQIBADANBg...\n-----END PRIVATE', 'KEY-----'].join(' ');
const REAL_PG_URL = ['postgres', 'ql://svc:re4l-pw@ep-x.neon.tech/neondb'].join('');
const REAL_PG_URL2 = ['postgres', 'ql://admin:S3cretPw@ep-real.neon.tech/main'].join('');
// 값은 저엔트로피로 유지 — CI gitleaks(generic-api-key, 엔트로피 3.5+)에 걸리지 않으면서
// block-secrets의 12자+ 패턴에는 걸리는 범위를 지킨다.
const KAKAO_ASSIGNMENT = ['KAKAO_REST_API_', 'KEY=kakaokey111122223333'].join('');
const PII_ASSIGNMENT = ['PII_ENCRYPTION_', 'KEY=aaaabbbb1111222233'].join('');

interface HookOutput {
  systemMessage?: string;
  hookSpecificOutput?: {
    hookEventName?: string;
    permissionDecision?: string;
    permissionDecisionReason?: string;
    additionalContext?: string;
  };
}

/** 훅 스크립트를 실제 node 프로세스로 실행하고 stdout JSON을 파싱한다. 출력이 없으면 null. */
function runHook(hookFile: string, input: unknown, cwd: string = root): HookOutput | null {
  const stdout = execFileSync(process.execPath, [resolve(root, '.claude/hooks', hookFile)], {
    input: JSON.stringify(input),
    cwd,
    encoding: 'utf8',
    // 세션의 프로젝트 폴더가 새어 들어오면 그쪽 마커를 읽어 결과가 달라진다
    env: { ...process.env, CLAUDE_PROJECT_DIR: '' },
  });
  if (!stdout.trim()) return null;
  return JSON.parse(stdout) as HookOutput;
}

/** runHook 의 비동기판 — 사례가 많은 표는 프로세스를 동시에 띄워 시간을 줄인다. */
function runHookAsync(hookFile: string, input: unknown, cwd: string): Promise<HookOutput | null> {
  return new Promise((done, fail) => {
    const child = execFile(
      process.execPath,
      [resolve(root, '.claude/hooks', hookFile)],
      // timeout 은 settings.json 의 훅 제한(5초)과 같다 — 넘기면 실제로도 차단하지 못한다
      { cwd, encoding: 'utf8', timeout: 5000, env: { ...process.env, CLAUDE_PROJECT_DIR: '' } },
      (err, stdout) => (err ? fail(err) : done(stdout.trim() ? (JSON.parse(stdout) as HookOutput) : null)),
    );
    child.stdin?.end(JSON.stringify(input));
  });
}

const decisionOf = (out: HookOutput | null) => out?.hookSpecificOutput?.permissionDecision;

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'claude-hooks-test-'));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/**
 * 훅이 올바르게 동작해도 settings.json 의 matcher 가 그 도구를 덮지 않으면 아무 일도
 * 일어나지 않는다. 2026-09-05 감사에서 실제로 그랬다 — matcher 가 "Write|Edit|Bash" 라
 * PowerShell 도구로 보낸 Postgres 연결 문자열이 block-secrets 를 그대로 통과했다
 * (Bash 로 보낸 같은 내용은 정상 차단됐다). deploy-gate 도 같은 구멍이었다.
 *
 * 훅 로직이 아니라 **배선**이 깨진 경우라 아래 다른 테스트가 전부 통과하면서도
 * 가드가 무력했다. 그래서 배선 자체를 계약으로 고정한다.
 */
describe('settings.json — 훅 matcher 가 셸 도구를 전부 덮는가', () => {
  interface HookMatcher {
    matcher: string;
    hooks: Array<{ command?: string }>;
  }
  interface Settings {
    hooks: Record<string, HookMatcher[]>;
  }

  const settings = JSON.parse(
    readFileSync(resolve(root, '.claude/settings.json'), 'utf8'),
  ) as Settings;

  /** 지정 훅 스크립트를 실행하는 항목의 matcher 를 찾는다. */
  function matcherFor(event: string, hookFile: string): string {
    const entry = (settings.hooks[event] ?? []).find((h) =>
      h.hooks.some((x) => x.command?.includes(hookFile)),
    );
    if (!entry) throw new Error(`${event} 에 ${hookFile} 훅이 등록돼 있지 않다`);
    return entry.matcher;
  }

  /** 셸 명령을 실행할 수 있는 도구 — 시크릿 유출·직접 배포 경로가 열리는 곳. */
  const SHELL_TOOLS = ['Bash', 'PowerShell'];
  /** 파일을 쓰는 도구 — 시크릿이 파일로 들어가는 경로. */
  const WRITE_TOOLS = ['Write', 'Edit', 'NotebookEdit'];

  it.each([...WRITE_TOOLS, ...SHELL_TOOLS])(
    'block-secrets 가 %s 도구를 덮는다',
    (tool) => {
      expect(new RegExp(matcherFor('PreToolUse', 'block-secrets')).test(tool)).toBe(true);
    },
  );

  it.each(SHELL_TOOLS)('deploy-gate 가 %s 도구를 덮는다', (tool) => {
    expect(new RegExp(matcherFor('PreToolUse', 'deploy-gate')).test(tool)).toBe(true);
  });

  it.each(WRITE_TOOLS)('fetch-in-components 가 %s 도구를 덮는다', (tool) => {
    expect(new RegExp(matcherFor('PostToolUse', 'fetch-in-components')).test(tool)).toBe(true);
  });

  // 상대 경로로 부르면 셸이 다른 폴더에 있을 때 훅 파일을 찾지 못하고 exit 1 로 끝난다.
  // exit 1 은 차단이 아니라 "경고 후 진행"이라 가드가 조용히 꺼진다(2026-12-22 점검).
  it('모든 훅을 프로젝트 폴더 기준 경로로 부른다', () => {
    const commands = Object.values(settings.hooks).flat().flatMap((h) => h.hooks.map((x) => x.command ?? ''));
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(command).toContain('$CLAUDE_PROJECT_DIR/.claude/hooks/');
  });
});

describe('block-secrets — 시크릿 평문 차단', () => {
  it('소스 파일에 실제 Postgres 연결 문자열 대입을 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'api/src/lib/db.ts',
        content: `const DATABASE_URL = '${REAL_PG_URL}'`,
      },
    });
    expect(decisionOf(out)).toBe('deny');
  });

  it('process.env 참조는 통과시킨다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'api/src/lib/db.ts',
        content: 'const url = process.env.DATABASE_URL;',
      },
    });
    expect(out).toBeNull();
  });

  it('문서 파일에서 시크릿 이름=값 형태의 예시는 통과시킨다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'docs/SETUP.md',
        content: `${KAKAO_ASSIGNMENT} 형식으로 Secret Manager에 등록한다.`,
      },
    });
    expect(out).toBeNull();
  });

  it('같은 내용이 소스 파일이면 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'functions/src/config.ts',
        content: KAKAO_ASSIGNMENT,
      },
    });
    expect(decisionOf(out)).toBe('deny');
  });

  it('문서 파일이라도 PEM Private Key 값은 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'docs/OPS.md',
        content: PEM_BLOCK,
      },
    });
    expect(decisionOf(out)).toBe('deny');
  });

  it('문서 파일이라도 자격증명이 든 Postgres URL 값은 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: 'docs/DB.md',
        content: `접속: ${REAL_PG_URL2}`,
      },
    });
    expect(decisionOf(out)).toBe('deny');
  });

  it('문서의 placeholder(user:password@host)는 통과시킨다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        file_path: '.agent/rules/secret-guard.md',
        content: '형식: postgresql://user:password@host/dbname',
      },
    });
    expect(out).toBeNull();
  });

  it('노트북 셀(new_source)에 쓰는 시크릿도 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: { notebook_path: 'analysis.ipynb', new_source: PEM_BLOCK },
    });
    expect(decisionOf(out)).toBe('deny');
  });

  it('Bash로 .env에 시크릿을 쓰는 우회를 차단한다', () => {
    const out = runHook('block-secrets.mjs', {
      tool_input: {
        command: `echo "${PII_ASSIGNMENT}" >> api/.env`,
      },
    });
    expect(decisionOf(out)).toBe('deny');
  });
});

describe('deploy-gate — 미검증 직접 배포 차단', () => {
  /** 마커 유무·나이를 제어할 수 있는 격리된 cwd를 만든다. */
  function gateDir(markerAgeMinutes?: number): string {
    const dir = makeTempDir();
    mkdirSync(join(dir, '.claude'), { recursive: true });
    if (markerAgeMinutes !== undefined) {
      const marker = join(dir, '.claude', '.deploy-verified');
      writeFileSync(marker, new Date().toISOString());
      const t = new Date(Date.now() - markerAgeMinutes * 60_000);
      utimesSync(marker, t, t);
    }
    return dir;
  }

  it('마커 없이 firebase deploy를 차단한다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'firebase deploy --only hosting' } }, gateDir());
    expect(decisionOf(out)).toBe('deny');
  });

  it('30분 이내 마커가 있으면 통과시킨다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'firebase deploy --only hosting' } }, gateDir(5));
    expect(decisionOf(out)).toBeUndefined();
    expect(out?.systemMessage).toContain('마커 확인됨');
  });

  it('만료된 마커(30분 초과)는 차단한다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'gcloud run deploy performance-management-api' } }, gateDir(31));
    expect(decisionOf(out)).toBe('deny');
  });

  it('환경변수 접두(FOO=1 firebase deploy)로는 게이트를 우회할 수 없다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'FOO=1 firebase deploy --only functions' } }, gateDir());
    expect(decisionOf(out)).toBe('deny');
  });

  it('SKIP_DEPLOY_GATE는 경고와 함께 통과시킨다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'SKIP_DEPLOY_GATE=1 firebase deploy' } }, gateDir());
    expect(decisionOf(out)).toBeUndefined();
    expect(out?.systemMessage).toContain('SKIP_DEPLOY_GATE');
  });

  it('따옴표 안의 deploy 문구(커밋 메시지)에는 오탐하지 않는다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'git commit -m "chore: firebase deploy 준비"' } }, gateDir());
    expect(out).toBeNull();
  });

  it('배포와 무관한 명령은 건드리지 않는다', () => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command: 'npm run build && npm test' } }, gateDir());
    expect(out).toBeNull();
  });

  // ── 우회 경로 (2026-09-05 2차 감사에서 실측으로 발견) ──────────────
  // 아래 다섯 가지는 전부 "통과"였다. 게이트가 막으려는 것은 검증 없는 직접 배포이고,
  // 셸이 같은 일을 하는 다른 표기법을 얼마든지 제공한다.
  //
  // bash -c "..." 는 특히 고약하다 — 따옴표 안 문구 오탐을 막으려고 넣은 스트리핑이
  // 오히려 배포 명령을 지워 버린다. 방어 장치가 우회 경로가 된 경우다.
  it.each([
    ['bash -c 로 감싼 배포', 'bash -c "firebase deploy --only hosting"'],
    ['sh -c 홑따옴표로 감싼 배포', "sh -c 'firebase deploy'"],
    ['node_modules 경로 접두', './node_modules/.bin/firebase deploy'],
    ['npm exec 경유', 'npm exec -- firebase deploy'],
    ['gcloud 경로 접두', '/usr/bin/gcloud run deploy performance-management-api'],
  ])('우회를 차단한다 — %s', (_label, command) => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(decisionOf(out)).toBe('deny');
  });

  // 2026-12-22 점검에서 실측으로 통과한 표기들. 하위 명령 앞에 옵션이 끼거나, Windows 실행 파일·
  // PowerShell 로 부르거나, 괄호·호출 연산자로 감싸면 "명령 머리 + 공백 + deploy" 정규식이 놓쳤다.
  it.concurrent.each([
    ['전역 옵션이 앞에 온 firebase', 'firebase --project x deploy'],
    ['값 없는 전역 옵션', 'firebase --debug deploy --only hosting'],
    ['npx 긴 옵션', 'npx --yes firebase-tools deploy'],
    ['npx 패키지 지정', 'npx -p firebase-tools firebase deploy'],
    ['버전 고정 + 전역 옵션', 'npx --yes firebase-tools@15.31.0 --project x deploy'],
    ['Windows 실행 파일', 'npx.cmd firebase.cmd deploy'],
    ['gcloud 전역 옵션', 'gcloud --project x run deploy performance-management-api'],
    ['gcloud beta 트랙', 'gcloud beta run deploy performance-management-api'],
    ['gcloud run 뒤 옵션', 'gcloud run --region asia-northeast3 deploy api'],
    ['서브셸 괄호', '(firebase deploy)'],
    ['명령 치환', 'out="$(npx firebase-tools deploy --only hosting 2>&1)"'],
    ['백틱 명령 치환', 'out="`firebase deploy`"'],
    ['PowerShell 호출 연산자', '& firebase deploy'],
    ['따옴표로 감싼 실행 파일 경로', '& "C:\\Program Files\\npm\\firebase.cmd" deploy'],
    ['powershell -Command', "powershell -NoProfile -Command 'firebase deploy'"],
    ['cmd /c', 'cmd /c firebase deploy'],
    ['timeout 으로 감싼 배포', 'timeout 600 firebase deploy'],
    ['백그라운드 뒤 배포', 'sleep 1 & firebase deploy'],
    ['조건문 안의 배포', 'if true; then firebase deploy; fi'],
  ])('우회를 차단한다(2026-12-22) — %s', async (_label, command) => {
    const out = await runHookAsync('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(decisionOf(out)).toBe('deny');
  });

  it.concurrent.each([
    ['미리보기 채널 배포', 'firebase hosting:channel:deploy pr1 --project x'],
    ['에뮬레이터', 'npx --yes firebase-tools@15.31.0 emulators:start --only auth'],
    ['Cloud Run 조회', 'gcloud run revisions list --service performance-management-api'],
    ['함수 로그', 'firebase functions:log --only deployCheck'],
    ['배포 스크립트 이름을 가진 git 명령', 'git log --oneline -- .github/workflows/deploy.yml'],
    ['주석', '# firebase deploy 는 하지 않는다\ngit status'],
    ['홑따옴표 안의 백틱 예시', "git commit -m 'docs: `firebase deploy` 설명'"],
    ['이스케이프한 백틱 예시', 'gh pr comment 1 --body "\\`firebase deploy\\` 는 쓰지 않는다"'],
    ['배포 뒤 상태 조회', 'gcloud run services describe api && echo deploy'],
  ])('오탐하지 않는다(2026-12-22) — %s', async (_label, command) => {
    const out = await runHookAsync('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(out).toBeNull();
  });

  // 훅은 5초(settings.json timeout)를 넘기면 차단하지 못한다. 옵션이 많은 명령에서 정규식이
  // 폭주하면 그것도 우회 경로다.
  it.concurrent.each([
    ['firebase', `firebase ${'--a b '.repeat(2000)}x`],
    ['gcloud', `gcloud ${'--a b '.repeat(500)}x`],
    ['npx', `npx ${'--a b '.repeat(500)}x`],
  ])('옵션이 아주 많은 명령도 제때 끝난다 — %s', async (_label, command) => {
    await expect(runHookAsync('deploy-gate.mjs', { tool_input: { command } }, gateDir())).resolves.toBeNull();
  });

  // 위 강화가 오탐으로 번지지 않는지 — 배포를 실행하지 않는 문구는 계속 통과해야 한다.
  it.each([
    ['커밋 메시지 안의 경로형 문구', 'git commit -m "chore: ./node_modules/.bin/firebase deploy 정리"'],
    ['배포 문서를 grep', 'grep -rn "firebase deploy" .agent/workflows/'],
    ['firebase 비배포 명령', 'firebase projects:list'],
  ])('오탐하지 않는다 — %s', (_label, command) => {
    const out = runHook('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(out).toBeNull();
  });

  // heredoc 본문은 stdin 으로 넘어가는 데이터지 실행되는 명령이 아니다.
  // 이 게이트를 강화한 커밋 자신이 여기 걸렸다 — 커밋 메시지에 우회 예시를 적었더니
  // 강화된 정규식이 heredoc 본문을 명령으로 읽었다. 데이터와 실행을 가른다.
  // 구분자 뒤에 파이프·리다이렉트가 붙는 형태(`<<'MSG' | tail -6`)를 반드시 포함한다.
  // 처음 구현은 구분자 바로 뒤 개행을 요구해서 이 형태를 heredoc 으로 인식하지 못했고,
  // 테스트가 개행 형태만 덮는 바람에 통과해 버렸다 — 좁은 테스트가 결함을 가렸다.
  it.each([
    ['구분자 뒤 개행', "git commit --file=- <<'MSG'"],
    ['구분자 뒤 파이프', "git commit --file=- 2>&1 <<'MSG' | tail -6"],
    ['따옴표 없는 구분자', 'git commit --file=- <<MSG'],
  ])('heredoc 본문의 배포 명령에는 오탐하지 않는다 — %s', (_label, opener) => {
    const command = [
      opener,
      'fix: 배포 게이트 우회를 막는다',
      '',
      '아래 우회가 전부 통과했다:',
      '  ./node_modules/.bin/firebase deploy',
      '  npm exec -- firebase deploy',
      '  gcloud run deploy performance-management-api',
      'MSG',
    ].join('\n');
    const out = runHook('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(out).toBeNull();
  });

  it('셸에 먹이는 heredoc 은 본문이 실행되므로 차단한다', () => {
    const command = ["bash <<'EOF'", 'firebase deploy --only hosting', 'EOF'].join('\n');
    const out = runHook('deploy-gate.mjs', { tool_input: { command } }, gateDir());
    expect(decisionOf(out)).toBe('deny');
  });
});

describe('fetch-in-components — 컴포넌트 내 fetch() 직접 호출 감지', () => {
  /** src/components/ 경로 구조를 가진 임시 파일을 만든다. */
  function componentFile(content: string): string {
    const dir = makeTempDir();
    const compDir = join(dir, 'src', 'components', 'admin');
    mkdirSync(compDir, { recursive: true });
    const file = join(compDir, 'Sample.tsx');
    writeFileSync(file, content);
    return file;
  }

  it('fetch() 직접 호출 시 경고를 낸다', () => {
    const file = componentFile("const res = await fetch('/api/clients');\n");
    const out = runHook('fetch-in-components.mjs', { tool_input: { file_path: file } });
    expect(out?.systemMessage).toContain('fetch() 직접 호출 감지');
  });

  it('apiFetch 래퍼 사용은 경고하지 않는다', () => {
    const file = componentFile("const res = await apiFetch('/api/clients');\n");
    const out = runHook('fetch-in-components.mjs', { tool_input: { file_path: file } });
    expect(out).toBeNull();
  });

  it('src/components/ 밖 파일은 검사하지 않는다', () => {
    const dir = makeTempDir();
    const file = join(dir, 'apiClient.ts');
    writeFileSync(file, "fetch('/x');");
    const out = runHook('fetch-in-components.mjs', { tool_input: { file_path: file } });
    expect(out).toBeNull();
  });
});

describe('router-prisma — 라우터의 Prisma 직접 import 감지', () => {
  /** api/src/routes/ 경로 구조를 가진 임시 파일을 만든다. */
  function routeFile(name: string, content: string): string {
    const dir = makeTempDir();
    const routesDir = join(dir, 'api', 'src', 'routes');
    mkdirSync(routesDir, { recursive: true });
    const file = join(routesDir, name);
    writeFileSync(file, content);
    return file;
  }

  it('새 라우터가 lib/prisma를 import하면 경고한다', () => {
    const file = routeFile('newDomain.ts', "import { prisma } from '../lib/prisma.js';\n");
    const out = runHook('router-prisma.mjs', { tool_input: { file_path: file } });
    expect(out?.systemMessage).toContain('라우터에서 Prisma 직접 import');
    expect(out?.hookSpecificOutput?.additionalContext).toContain('services/');
  });

  it('서비스를 import하는 라우터는 경고하지 않는다', () => {
    const file = routeFile('newDomain.ts', "import { listItems } from '../services/newDomainService.js';\n");
    expect(runHook('router-prisma.mjs', { tool_input: { file_path: file } })).toBeNull();
  });

  it('동결 목록이 비었으므로(2026-09-25 전부 이관) 예전 위반 파일도 경고한다', () => {
    const file = routeFile('exports.ts', "import { prisma } from '../lib/prisma.js';\n");
    const out = runHook('router-prisma.mjs', { tool_input: { file_path: file } });
    expect(out?.systemMessage).toContain('라우터에서 Prisma 직접 import');
  });

  it('routes/ 밖(서비스)은 검사하지 않는다', () => {
    const dir = makeTempDir();
    const svcDir = join(dir, 'api', 'src', 'services');
    mkdirSync(svcDir, { recursive: true });
    const file = join(svcDir, 'fooService.ts');
    writeFileSync(file, "import { prisma } from '../lib/prisma.js';\n");
    expect(runHook('router-prisma.mjs', { tool_input: { file_path: file } })).toBeNull();
  });

  it.each(['Write', 'Edit', 'NotebookEdit'])('settings.json 에서 %s 도구를 덮는다', (tool) => {
    const settings = JSON.parse(readFileSync(resolve(root, '.claude/settings.json'), 'utf8')) as {
      hooks: Record<string, Array<{ matcher: string; hooks: Array<{ command?: string }> }>>;
    };
    const entry = (settings.hooks.PostToolUse ?? []).find((h) => h.hooks.some((x) => x.command?.includes('router-prisma')));
    expect(entry, 'PostToolUse 에 router-prisma 훅이 등록돼 있지 않다').toBeDefined();
    expect(new RegExp(entry!.matcher).test(tool)).toBe(true);
  });
});
