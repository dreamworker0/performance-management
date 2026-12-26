// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
const exists = (path: string) => existsSync(resolve(root, path));

function expectTermsInOrder(text: string, terms: string[]): void {
  let cursor = 0;

  for (const term of terms) {
    const position = text.indexOf(term, cursor);
    expect(position, `${term} 항목이 앞선 절차 다음에 있어야 합니다.`).toBeGreaterThanOrEqual(cursor);
    cursor = position + term.length;
  }
}

function extractJob(workflow: string, jobName: string, nextJobName?: string): string {
  const start = workflow.indexOf(`  ${jobName}:`);
  if (start < 0) return '';
  const end = nextJobName ? workflow.indexOf(`  ${nextJobName}:`, start + 1) : workflow.length;
  return workflow.slice(start, end < 0 ? workflow.length : end);
}

describe('Cloud Run API 배포 계약', () => {
  const workflow = read('.github/workflows/deploy-api.yml');
  const guardJob = extractJob(workflow, 'migration-guard', 'deploy-api');
  const deployJob = extractJob(workflow, 'deploy-api', 'migrate-api');
  const migrateJob = extractJob(workflow, 'migrate-api');

  it('배포와 마이그레이션을 상호 배타적인 operation으로 실행한다', () => {
    expect(workflow).toMatch(/operation:\s*\r?\n(?: {8}.+\r?\n)* {8}type: choice/);
    expect(workflow).toContain('- deploy_only');
    expect(workflow).toContain('- migrate_only');
    expect(workflow).not.toContain('run_migration');

    // 한 job이 배포와 마이그레이션을 동시에 하지 않는다 — 순서를 운영자가 정할 수 있게 하는 핵심 불변식.
    expect(deployJob).toContain('gcloud run deploy performance-management-api');
    expect(deployJob).not.toContain('prisma migrate deploy');
    expect(migrateJob).toContain('npx prisma migrate deploy');
    expect(migrateJob).not.toContain('gcloud run deploy');
  });

  it('마이그레이션은 자동화하지 않고 수동 트리거로만 실행한다', () => {
    expect(migrateJob).toContain(
      "if: ${{ github.event_name == 'workflow_dispatch' && inputs.operation == 'migrate_only' }}",
    );
  });

  it('자동 배포는 CI가 성공한 master 커밋에만 반응한다', () => {
    // push 직결이 아니라 workflow_run이다 — CI(린트·테스트·빌드)가 초록일 때만 이어진다.
    // deploy.yml과 같은 방식이라 두 파이프라인의 게이트가 어긋나지 않는다.
    expect(workflow).toContain('workflow_run:');
    expect(workflow).toContain('workflows: ["CI — 린트 · 테스트 · 빌드"]');
    expect(workflow).toContain('branches: [master]');
    // push 트리거는 남기지 않는다 — 남으면 CI를 우회하는 두 번째 경로가 된다.
    expect(workflow).not.toMatch(/^\s{2}push:/m);

    // 배선: 가드 통과 없이는 자동 배포가 없다.
    expect(deployJob).toContain('needs: [migration-guard]');
    // 자동 경로는 가드 성공 + api 변경이 둘 다 있어야 한다(성공을 명시적으로 요구 — 설정
    // 실수로 가드가 skip돼도 배포되지 않는다).
    expect(deployJob).toContain("needs.migration-guard.result == 'success'");
    expect(deployJob).toContain("needs.migration-guard.outputs.api_changed == 'true'");
    // 수동 경로는 가드가 skip되므로 failure만 막는다.
    expect(deployJob).toContain("needs.migration-guard.result != 'failure'");
    expect(deployJob).toContain("inputs.operation == 'deploy_only'");
  });

  // 2026-09-25 — 배포 후 검증이 실패해도 새 리비전이 트래픽을 계속 받아 사람이
  // update-traffic 을 쳐야 했다(ROLLBACK.md). 자동 롤백의 세 조건을 고정한다.
  it('검증이 실패하면 직전 리비전으로 트래픽을 되돌리고, 잡은 실패로 남긴다', () => {
    // 1) 배포 **전에** 롤백 목적지를 기록한다
    const prevAt = deployJob.indexOf('id: prev');
    const deployAt = deployJob.indexOf('gcloud run deploy performance-management-api');
    expect(prevAt, '직전 리비전 기록 단계가 없습니다.').toBeGreaterThan(-1);
    expect(prevAt, '직전 리비전은 배포보다 먼저 기록해야 합니다.').toBeLessThan(deployAt);

    // 2) 실패했을 때만, 배포가 실제로 시도됐고 목적지가 있을 때만 되돌린다
    expect(deployJob).toContain(
      "if: ${{ failure() && steps.deploy.outcome != 'skipped' && steps.prev.outputs.revision != '' }}",
    );
    expect(deployJob).toContain('gcloud run services update-traffic performance-management-api');
    expect(deployJob).toContain('--to-revisions="${PREV_REVISION}=100"');

    // 3) 롤백 단계가 잡을 성공으로 뒤집지 않는다 — continue-on-error 금지
    const rollback = deployJob.slice(deployJob.indexOf('검증 실패 시 직전 리비전으로 되돌림'));
    expect(rollback).not.toContain('continue-on-error');
  });

  it('workflow_run에서 CI가 검증한 커밋을 체크아웃한다', () => {
    // workflow_run의 기본 체크아웃은 기본 브랜치 최신이라 CI가 검증한 커밋과 다를 수 있다.
    // 세 잡 전부 head_sha를 명시해야 "검증한 것과 배포한 것"이 어긋나지 않는다.
    for (const job of [guardJob, deployJob, migrateJob]) {
      expect(job).toContain('ref: ${{ github.event.workflow_run.head_sha || github.sha }}');
    }
  });

  it('이미지 태그·SENTRY_RELEASE는 체크아웃한 커밋과 같은 SHA로 정한다', () => {
    // workflow_run에서 GITHUB_SHA는 "트리거 시점의 기본 브랜치 HEAD"다. CI가 도는 사이 다음
    // 커밋이 master에 들어오면 체크아웃(head_sha)과 갈린다. 2026-10-05 run 37250803794는
    // 8cf278c를 빌드해 놓고 리비전에 SENTRY_RELEASE=ed5df32를 새겼고, 다음 run의 가드가
    // 그 값을 운영 커밋으로 읽어 ed5df32의 api/ 변경을 "이미 배포됨"으로 판정해 건너뛰었다.
    const commands = deployJob
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    expect(commands).not.toContain('GITHUB_SHA');
    // github.sha는 head_sha가 없을 때(workflow_dispatch)의 대체값으로만 쓴다.
    expect(commands.replaceAll('github.event.workflow_run.head_sha || github.sha', '')).not.toContain('github.sha');

    // 배포 SHA는 체크아웃 ref와 같은 식 하나에서 나온다.
    expect(deployJob).toContain('DEPLOY_SHA: ${{ github.event.workflow_run.head_sha || github.sha }}');
    expect(commands).toContain('docker build -t "${IMAGE}:${DEPLOY_SHA}"');
    expect(commands).toContain('docker push "${IMAGE}:${DEPLOY_SHA}"');
    expect(commands).toContain('--image "${IMAGE}:${DEPLOY_SHA}"');

    // 식이 같아도 실제로 체크아웃된 커밋과 대조해 둔다 — 어긋나면 빌드 전에 멈춘다.
    expect(commands).toContain('git rev-parse HEAD');
    expect(commands.indexOf('git rev-parse HEAD')).toBeLessThan(commands.indexOf('docker build'));
  });

  it('새 마이그레이션이 섞이면 자동 배포를 중단시킨다 (판정 불가도 실패 처리)', () => {
    expect(guardJob).toContain(
      "if: ${{ github.event_name == 'workflow_run' && github.event.workflow_run.conclusion == 'success' }}",
    );
    // 마이그레이션 디렉토리 변경 여부로 판정한다.
    expect(guardJob).toContain('api/prisma/migrations');
    // 기준점은 운영 리비전에 새겨진 SENTRY_RELEASE — github.event.before(push 전용)가 아니다.
    expect(guardJob).toContain('SENTRY_RELEASE');
    // 기준 커밋을 못 찾으면 통과시키지 않는다 — fail-closed.
    expect(guardJob).toContain('git cat-file -e');
    expect(guardJob).toMatch(/exit 1/);
    // 가드 자신은 배포도 마이그레이션도 수행하지 않는다.
    expect(guardJob).not.toContain('gcloud run deploy');
    expect(guardJob).not.toContain('prisma migrate deploy');
  });

  it('운영보다 앞서지 않은 커밋으로는 자동 배포하지 않는다', () => {
    // CI 재실행 등으로 옛 커밋이 흘러들면 diff 방향이 뒤집혀 되돌림 배포가 된다.
    // 조상 관계를 확인해 그 경우를 배포 대상에서 뺀다(실패가 아니라 skip).
    expect(guardJob).toContain('git merge-base --is-ancestor');
  });

  it('deploy_only가 readiness와 최신 revision 트래픽을 검증한다', () => {
    expect(deployJob).toContain('/health/ready');
    expect(deployJob).toContain('latestReadyRevisionName');
    expect(deployJob).toContain('status.traffic');
  });

  it('배포 게이트가 Firebase Auth 점검 결과를 단언한다', () => {
    // /health/ready가 오랫동안 FIREBASE_PROJECT_ID 존재만 확인해, 인증이 죽어도
    // ready를 반환했다. 인증 점검이 ready에서 빠지는 변경이 생겨도 게이트가
    // 조용히 약해지지 않도록 checks.auth를 따로 단언한다.
    expect(deployJob).toContain('.checks.auth == "ok"');
  });

  it('배포 리비전에 커밋 SHA를 SENTRY_RELEASE로 새긴다', () => {
    // 배포본이 어느 커밋인지 리비전에 남지 않아 생성 시각으로 추론해야 했다.
    // 커밋 SHA를 리비전 env에 새겨 `gcloud run revisions describe`로 직접 읽게 한다.
    expect(deployJob).toMatch(/--update-env-vars\s+"SENTRY_RELEASE=\$\{DEPLOY_SHA\}"/);

    // 기존 평문 env(FIREBASE_PROJECT_ID·CORS_ORIGINS)를 통째로 지우는 덮어쓰기 플래그를
    // 실행문에서 쓰지 않는지 본다. 설명 주석에는 그 플래그 이름이 등장할 수 있으므로
    // 주석 줄을 걷어내고 검사한다.
    const deployCommands = deployJob
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    expect(deployCommands).not.toContain('--set-env-vars');

    // 새긴 값이 실제로 Sentry 릴리스로 쓰여야 마커가 의미를 갖는다.
    expect(read('api/src/lib/sentry.ts')).toContain('process.env.SENTRY_RELEASE');
  });
});

describe('Hosting·Functions 배포 릴리스 계약', () => {
  const deployWorkflow = read('.github/workflows/deploy.yml');
  const buildStep = deployWorkflow.slice(
    deployWorkflow.indexOf('- name: Build'),
    deployWorkflow.indexOf('- name: Firebase 자격증명 설정'),
  );

  it('프론트 빌드에 배포 대상 커밋 SHA를 VITE_SENTRY_RELEASE로 주입한다', () => {
    // API 리비전에는 SENTRY_RELEASE가 새겨지는데 프론트 번들에는 없었다. 브라우저 에러를
    // 배포본에 묶지 못해 같은 이슈(JAVASCRIPT-REACT-67)를 두 번에 걸쳐 잡았다.
    expect(buildStep).toContain('VITE_SENTRY_RELEASE:');

    // workflow_run으로 이어지는 배포는 github.sha가 CI가 검증한 커밋과 다를 수 있다.
    // checkout(ref)과 같은 식을 써야 릴리스 이름이 실제 배포된 코드를 가리킨다.
    expect(buildStep).toContain('github.event.workflow_run.head_sha || github.sha');
    expect(deployWorkflow).toContain('ref: ${{ github.event.workflow_run.head_sha || github.sha }}');
  });

  it('자동 배포에서는 CI가 이미 한 검증을 다시 하지 않는다', () => {
    // workflow_run(CI 성공)으로 들어온 커밋은 정의상 CI를 통과한 커밋이라 같은 검증을
    // 두 번 돌려도 새로 잡히는 것이 없다. 2026-09-01~14 실측: Deploy 118회 평균 5.4분.
    // 검증 단계가 남아 있다면 반드시 수동 배포 가드가 붙어 있어야 한다.
    const runLines = deployWorkflow
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    for (const cmd of ['vitest run', 'npm run audit', 'prisma generate']) {
      const idx = runLines.indexOf(cmd);
      if (idx < 0) continue;
      // 해당 명령이 속한 스텝 블록에 workflow_dispatch 가드가 있는지 본다.
      const stepStart = runLines.lastIndexOf('- name:', idx);
      const block = runLines.slice(stepStart, idx);
      expect(block, `"${cmd}" 가 수동 배포 가드 없이 남아 있습니다.`).toContain(
        "github.event_name == 'workflow_dispatch'",
      );
    }
  });

  it('수동 배포는 CI 게이트를 우회하므로 검증을 남긴다', () => {
    // workflow_dispatch 는 workflow_run 게이트를 타지 않는다. #202 에서 검증 단계를
    // 통째로 지웠더니 비상 수동 배포에 안전망이 하나도 남지 않았다.
    expect(deployWorkflow).toContain('- name: Unit tests (수동 배포일 때만)');
    expect(deployWorkflow).toContain('- name: Security audit (수동 배포일 때만)');
  });

  it('배포에 실제로 필요한 준비 단계는 남긴다', () => {
    // functions.predeploy가 `npm --prefix functions run build`를 돌리므로 functions
    // 의존성이 있어야 하고, hosting.public이 dist라 빌드 산출물이 있어야 한다.
    expect(deployWorkflow).toContain('- name: Install functions dependencies');
    expect(deployWorkflow).toContain('- name: Build');
  });

  it('주입한 값을 프론트 Sentry 초기화가 실제로 읽는다', () => {
    expect(read('src/lib/sentry.ts')).toContain('import.meta.env.VITE_SENTRY_RELEASE');
  });

  it('Functions 런타임에도 같은 릴리스 이름을 싣는다', () => {
    // firebase-tools가 functions/.env를 런타임 환경변수로 올린다. 프론트·API와 릴리스
    // 이름이 같아야 한 배포본의 에러를 세 곳에서 같은 이름으로 묶어 볼 수 있다.
    //
    // 이 두 줄을 2026-09-04에 한 번 뺐다가 되돌렸다. Cloud Functions 배포가 깨졌을 때
    // 배포 입력에서 바뀐 것이 이것뿐이라 원인으로 지목했는데 틀렸다 — 진짜 원인은
    // 빌드 서비스 계정에 roles/logging.logWriter가 없던 것이었다. 경위는 deploy.yml 주석.
    const envStep = deployWorkflow.slice(
      deployWorkflow.indexOf('- name: Create .env files'),
      deployWorkflow.indexOf('- name: Build'),
    );
    expect(envStep).toContain('SENTRY_RELEASE=${{ github.event.workflow_run.head_sha || github.sha }}');
    expect(read('functions/src/sentry.ts')).toContain('process.env.SENTRY_RELEASE');
  });
});

describe('API 통합 테스트 CI 계약', () => {
  const ci = read('.github/workflows/ci.yml');
  const apiJob = extractJob(ci, 'api', 'functions');

  it('api 잡이 일회성 PostgreSQL을 띄운다', () => {
    // 라우트 테스트는 전부 Prisma를 모킹한다. 복합 테넌트 FK·부분 UNIQUE·CHECK 제약과
    // lib/prisma.ts 확장은 실제 DB가 있어야만 한 줄이라도 실행된다.
    expect(apiJob).toContain('services:');
    expect(apiJob).toContain('image: postgres:16');
    expect(apiJob).toContain('pg_isready');
  });

  it('TEST_DATABASE_URL을 그 컨테이너로 물린다', () => {
    // 접속 문자열은 스텝에서 조립해 $GITHUB_ENV로 넘긴다(잡 수준 env에서는 job 컨텍스트를 못 쓴다).
    expect(apiJob).toContain('TEST_DATABASE_URL=');
    expect(apiJob).toContain('$GITHUB_ENV');
    // setup.ts의 운영 DB 가드에 걸리는 이름을 쓰면 통합 테스트가 통째로 죽는다
    expect(apiJob).not.toMatch(/TEST_DATABASE_URL=.*(prod|production)/i);
  });

  it('postgres 호스트 포트를 고정하지 않는다', () => {
    // 고정하면 같은 머신에서 이 잡이 둘 이상 동시에 뜰 때 두 번째가 반드시 깨진다.
    //   2026-09-15 실측: Bind for 0.0.0.0:5432 failed: port is already allocated
    // 셀프호스티드 러너가 한 PC에 여러 대 살고 있어 겹치는 것이 일상이다.
    // 주석에서 옛 설정을 설명하는 것은 괜찮다 — 실제 매핑 줄만 본다.
    expect(apiJob).not.toMatch(/^\s*-\s*5432:5432\s*$/m);
    // Docker가 잡아 준 포트를 job 컨텍스트로 읽어 쓴다.
    expect(apiJob).toMatch(/job\.services\.postgres\.ports\['5432'\]/);
  });

  it('테스트 전에 마이그레이션을 빈 DB에 적용한다', () => {
    expectTermsInOrder(apiJob, ['prisma migrate deploy', 'vitest run src/__tests__/integration']);
  });

  it('통합 테스트가 skip되면 실패시킨다', () => {
    // 배선이 끊기면 전부 skip되면서 조용히 초록이 된다 — 그 상태를 실패로 만든다.
    expect(apiJob).toContain('vitest run src/__tests__/integration');
    expect(apiJob).toMatch(/grep -qi "skipped"/);
    expect(apiJob).toContain('exit 1');
  });

  it('PII 확장 검증이 no-op으로 넘어가지 않게 키를 넣는다', () => {
    // 키가 없으면 암·복호화 테스트가 스스로 return해 검증이 사라진다(lib/pii.ts 설계).
    expect(apiJob).toContain('PII_ENCRYPTION_KEY=');
    // 리터럴 키를 워크플로에 박지 않는다 — 런마다 생성한다.
    expect(apiJob).toContain('openssl rand -base64 32');
  });
});

// GitHub은 Dependabot이 띄운 런에 Actions 시크릿을 넘기지 않는다(Dependabot 스코프는 별도).
// 그래서 secrets.ENV_FILE이 빈 문자열이 되고, .env 없이 prebuild(generate-sw-config.ts)가
// fail-closed로 죽어 dependabot PR이 CI를 통과할 수 없었다 — PR 12개가 두 달간 그 상태였다.
// 시크릿이 필요한 단계만 건너뛰고, 의존성 회귀를 잡는 단계는 계속 돌려야 한다.
const DEPENDABOT_GUARD = "github.actor != 'dependabot[bot]'";

function extractStep(job: string, stepName: string): string {
  const start = job.indexOf(`- name: ${stepName}`);
  if (start < 0) return '';
  const next = job.indexOf('      - name: ', start + 1);
  return job.slice(start, next < 0 ? job.length : next);
}

describe('CI 시크릿 게이트 계약 — dependabot PR', () => {
  const ci = read('.github/workflows/ci.yml');
  const preview = read('.github/workflows/preview.yml');
  const frontendJob = extractJob(ci, 'frontend', 'api');

  it('시크릿이 필요한 단계는 dependabot에서 건너뛴다', () => {
    for (const step of ['Create .env file', 'Build', 'Bundle size check']) {
      const block = extractStep(frontendJob, step);
      expect(block, `frontend 잡에서 "${step}" 단계를 찾지 못했습니다.`).not.toBe('');
      expect(block, `"${step}"에 dependabot 가드가 있어야 합니다.`).toContain(DEPENDABOT_GUARD);
    }
  });

  it('단위 테스트는 dependabot에서도 반드시 돌린다', () => {
    // 의존성 업데이트야말로 테스트가 필요하다 — 여기에 가드가 붙으면 안전망이 사라진다.
    // 다음 단계 앞의 설명 주석이 이 블록에 딸려 오고 그 주석에 dependabot이 등장하므로,
    // 주석 줄을 걷어낸 실행 정의만 본다.
    const unitStep = extractStep(frontendJob, 'Unit tests (with coverage gate)');
    expect(unitStep).not.toBe('');

    const unitDefinition = unitStep
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    expect(unitDefinition).not.toContain('if:');
  });

  it('preview 워크플로도 시크릿 단계를 전부 건너뛴다', () => {
    // 배포·코멘트 단계에는 이미 가드가 있었고, .env·Build만 빠져 있었다.
    for (const step of ['Create .env file', 'Build', 'Firebase 자격증명 설정', 'Deploy to Preview Channel']) {
      const block = extractStep(preview, step);
      expect(block, `preview.yml에서 "${step}" 단계를 찾지 못했습니다.`).not.toBe('');
      expect(block, `"${step}"에 dependabot 가드가 있어야 합니다.`).toContain(DEPENDABOT_GUARD);
    }
  });
});

// 미리보기 채널은 Firebase Hosting 사이트당 50개가 상한이다. PR이 닫혀도 채널이 남아
// 2026-09-16에 50개가 꽉 찼고, 그 뒤로 열리는 모든 PR의 preview 잡이 429
// ("channel quota reached")로 실패했다 — 손으로 50개를 지워 풀었다.
// 만료(7d)에 기대면 같은 일이 반복되므로 PR이 닫히는 시점에 지우는 것을 계약으로 고정한다.
describe('미리보기 채널 정리 계약', () => {
  const preview = read('.github/workflows/preview.yml');
  const deployJob = extractJob(preview, 'preview', 'cleanup');
  const cleanupJob = extractJob(preview, 'cleanup');

  it('PR이 닫히는 것도 트리거로 받는다', () => {
    // 기본 types(opened·synchronize·reopened)에는 closed가 없다 — 명시해야 잡이 돈다.
    expect(preview).toMatch(/types:\s*\[[^\]]*closed[^\]]*\]/);
  });

  it('닫힘 이벤트에서는 빌드·배포 잡이 돌지 않는다', () => {
    // 닫힌 PR에 채널을 다시 만들면 정리 잡과 경합한다.
    expect(deployJob).not.toBe('');
    expect(deployJob).toContain("github.event.action != 'closed'");
  });

  it('정리 잡은 닫힘 이벤트에서만 돌며 채널을 지운다', () => {
    expect(cleanupJob, 'preview.yml에 cleanup 잡이 없습니다.').not.toBe('');
    expect(cleanupJob).toContain("github.event.action == 'closed'");
    expect(cleanupJob).toContain('hosting:channel:delete');
  });

  it('배포와 정리가 같은 채널 ID 규칙을 쓴다', () => {
    // 두 곳이 어긋나면 정리 잡은 성공한 얼굴로 아무것도 지우지 않는다.
    const channelId = 'pr${{ github.event.number }}';
    expect(deployJob).toContain(`hosting:channel:deploy "${channelId}"`);
    expect(cleanupJob).toContain(`hosting:channel:delete "${channelId}"`);
  });

  it('지울 채널이 없어도 실패하지 않는다', () => {
    // dependabot PR처럼 채널을 만든 적 없는 PR이 닫히면 "not found"가 난다.
    // 그걸로 워크플로가 빨개지면 아무도 안 보게 된다.
    expect(cleanupJob).toMatch(/[Nn]ot [Ff]ound/);
  });
});

// 셀프호스티드 러너(이 PC의 WSL)에는 리눅스 node 가 설치돼 있지 않다. 러너 PATH 에
// /mnt/c/Program Files/nodejs 가 들어 있어서 setup-node 없이 npx 를 부르면 **Windows 의 npx**가
// 잡히고, cmd.exe 는 UNC 경로(\\wsl.localhost\…)를 못 써 C:\Windows 에서 돈다.
// preview.yml 의 cleanup 잡이 이 상태로 2026-09-24 부터 PR 이 닫힐 때마다 "could not locate
// firebase.json" 으로 실패했다(채널은 7일 만료로만 정리되고 있었다 — 2026-10-05 발견).
describe('셀프호스티드 러너 Node 계약', () => {
  const workflowFiles = ['automerge.yml', 'ci.yml', 'deploy-api.yml', 'deploy.yml', 'pg-backup.yml', 'pr-review.yml', 'preview.yml'] as const;

  function jobsOf(workflow: string): { name: string; body: string }[] {
    const lines = workflow.split('\n');
    const start = lines.findIndex((l) => /^jobs:\s*$/.test(l));
    const jobs: { name: string; lines: string[] }[] = [];
    for (const line of lines.slice(start + 1)) {
      const m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
      if (m) jobs.push({ name: m[1]!, lines: [] });
      else jobs.at(-1)?.lines.push(line);
    }
    // 주석의 "node"·"npm" 은 명령이 아니다
    return jobs.map((j) => ({ name: j.name, body: j.lines.filter((l) => !l.trim().startsWith('#')).join('\n') }));
  }

  it('저장소의 워크플로를 빠짐없이 본다', () => {
    const actual = readdirSync(resolve(root, '.github/workflows')).filter((f) => f.endsWith('.yml')).sort();
    expect(actual).toEqual([...workflowFiles].sort());
  });

  it.each(workflowFiles)('%s — npx·npm·node 를 쓰는 잡은 그보다 먼저 setup-node 를 둔다', (file) => {
    for (const job of jobsOf(read(`.github/workflows/${file}`))) {
      const firstUse = job.body.search(/(^|[\s"'(;&|])(npx|npm|node)\s/m);
      if (firstUse < 0) continue;
      const setup = job.body.indexOf('actions/setup-node');
      expect(setup, `${file} 의 ${job.name} 잡이 setup-node 없이 node 를 쓴다 — WSL 러너에서 Windows node 로 빠진다`)
        .toBeGreaterThanOrEqual(0);
      expect(setup, `${file} 의 ${job.name} 잡은 setup-node 가 node 사용보다 앞에 있어야 한다`).toBeLessThan(firstUse);
    }
  });
});

// 브라우저 검증(E2E·로그인 E2E·Lighthouse)은 매 커밋 CI 의 browser 잡에서 돈다.
// 2026-09-05 에 비용 때문에 nightly 로 뺐다가, CI 가 셀프호스티드로 옮겨(09-14) 비용 이유가 사라져
// 2026-09-25 되돌렸다. 되돌리면서 셀프호스티드 전제(포트 충돌·sudo 없음)와, 두 번 겪은
// "skip·NaN 인데 초록" 함정을 계약으로 고정한다.
describe('브라우저 검증(CI browser 잡) 계약', () => {
  const ci = read('.github/workflows/ci.yml');
  const browserJob = extractJob(ci, 'browser', 'audit');

  it('nightly 는 없고 browser 잡이 CI 에 있다', () => {
    expect(exists('.github/workflows/nightly.yml'), 'nightly.yml 이 되살아났습니다(browser 잡과 중복).').toBe(false);
    expect(browserJob, 'CI 에 browser 잡이 없습니다.').not.toBe('');
    expect(browserJob).toContain('playwright test');
  });

  it('프론트·API 변경에서만 돌고, 시크릿 없는 dependabot 은 건너뛴다', () => {
    expect(browserJob).toContain("needs.changes.outputs.run-frontend == 'true'");
    expect(browserJob).toContain("needs.changes.outputs.run-api == 'true'");
    expect(browserJob).toContain(DEPENDABOT_GUARD);
    // 빌드는 스스로 한다 — .env 없이 prebuild 가 fail-closed 로 죽는다
    expectTermsInOrder(browserJob, ['Create .env file', 'npm run build', 'playwright test']);
  });

  it('셀프호스티드 전제: 포트를 러너별로 나누고, 띄운 프로세스는 자기 그룹만 끈다', () => {
    expect(browserJob).toContain('RUNNER_NAME');
    // 호스티드 러너 이름에도 숫자가 있다("GitHub Actions 1000020053") — 그대로 쓰면 포트가 65535 를 넘는다.
    // 러너 이름의 숫자는 셀프호스티드일 때만 쓴다.
    expect(browserJob).toContain('"${RUNNER_ENVIRONMENT:-}" = "self-hosted"');
    for (const v of ['E2E_AUTH_PORT', 'E2E_API_PORT', 'E2E_PREVIEW_PORT', 'LH_PORT']) {
      expect(browserJob, `${v} 포트 배정이 없습니다.`).toContain(v);
    }
    // 이름으로 찾아 죽이면 같은 PC 의 다른 러너가 띄운 에뮬레이터까지 죽는다
    expect(browserJob).not.toContain('pkill');
    expect(browserJob).toContain('kill -- "-$(cat');
    // Playwright 프리뷰 포트가 러너별 값을 따른다
    expect(read('playwright.config.js')).toContain('process.env.E2E_PREVIEW_PORT');
  });

  it('sudo 없는 러너에서 Chromium 라이브러리가 빠지면 안내와 함께 바로 실패한다', () => {
    expect(browserJob).toContain('브라우저 실행 환경 점검');
    expect(browserJob).toContain('sudo npx playwright install-deps chromium');
  });

  // 인증 시나리오는 E2E_API_BASE 가 없으면 통째로 skip 되고 skip 은 실패가 아니다.
  // nightly 시절 그 값이 없어 한 번도 돌지 않았다.
  it('로그인 뒤 E2E 를 실제로 돌리고, skip 되면 실패시킨다', () => {
    expect(browserJob).toContain('E2E_API_BASE=');
    expect(browserJob).toContain('emulators:start --only auth');
    expect(browserJob).toContain('npx prisma migrate deploy');
    expect(browserJob).toContain('npm run db:seed');
    expect(browserJob).toContain('scripts/check-authenticated-e2e.ts');
    expect(exists('scripts/check-authenticated-e2e.ts')).toBe(true);
    // 운영 자격증명을 쓰지 않는다 — 일회성 서비스 컨테이너와 런마다 만드는 임시 키만
    expect(browserJob).not.toContain('secrets.DATABASE_URL');
    expect(browserJob).toContain('image: postgres:16');
  });

  // Lighthouse는 2026-09-12에 걷어냈다. 정적 프리뷰(staticDistDir)를 재느라 앱이 부팅되지
  // 않아 accessibility·best-practices가 NaN으로 나왔고, 전 항목이 warn이라 그 상태로도
  // run은 계속 success였다 — "검사가 있다고 믿지만 그 경로를 안 보는" 상태다.
  // (접근성은 e2e/accessibility-advanced.spec.ts의 axe도, 번들은 check-bundle-size.ts도 계속 본다)
  describe('Lighthouse는 실제 앱을 잴 때만 둔다', () => {
    const rcPath = 'lighthouserc.json';

    it('정적 프리뷰가 아니라 vite preview 서버를 잰다', () => {
      expect(exists('.lighthouserc.json'), '예전 설정 파일(.lighthouserc.json)이 되살아났습니다.').toBe(false);
      const rc = read(rcPath);
      expect(rc, 'staticDistDir 로 재면 앱이 부팅되지 않아 점수가 NaN이 된다(2026-09-12).').not.toContain('staticDistDir');
      expect(rc).toContain('startServerCommand');
      expect(rc).toContain('vite preview');
      // CI 가 러너별 포트로 덮어쓸 때도 vite preview 다
      expect(browserJob).toContain('--collect.startServerCommand="npx vite preview');
    });

    it('하드 게이트(error)가 하나 이상 있다 — 전부 warn이면 실패해도 run이 success다', () => {
      const rc = JSON.parse(read(rcPath)) as { ci: { assert: { assertions: Record<string, [string, unknown]> } } };
      const levels = Object.values(rc.ci.assert.assertions).map(([level]) => level);
      expect(levels).toContain('error');
    });

    it('browser 잡이 Lighthouse 를 돌리고, 점수가 비면 실패시키는 검증 단계를 거친다', () => {
      expect(browserJob).toContain('lhci');
      expect(browserJob).toContain('scripts/check-lighthouse-report.ts');
      expect(exists('scripts/check-lighthouse-report.ts')).toBe(true);
    });
  });
});

// 어떤 커밋에서 무엇을 건너뛰고 무엇을 계속 도는지 고정한다.
// 건너뛰는 쪽이 넓어지면 회귀가 새어 나가고, 좁아지면 과금이 돌아온다.
describe('변경 영역 게이트 계약', () => {
  const ci = read('.github/workflows/ci.yml');
  const changesJob = extractJob(ci, 'changes', 'static');
  const AREA_GATES = [
    ['frontend', 'api', 'run-frontend'],
    ['api', 'functions', 'run-api'],
    ['functions', 'rules', 'run-functions'],
    ['rules', 'browser', 'run-rules'],
  ] as const;

  it('소스 테스트 잡 넷은 각자 자기 영역 게이트를 가진다', () => {
    for (const [job, next, output] of AREA_GATES) {
      expect(
        extractJob(ci, job, next),
        `${job} 잡에 영역 게이트가 없습니다.`,
      ).toContain(`if: needs.changes.outputs.${output} == 'true'`);
    }
  });

  it('changes 잡이 네 영역 출력을 모두 내보낸다', () => {
    // 출력이 하나라도 비면 잡 조건(== 'true')이 거짓이 되어 그 영역이 조용히 skip된다.
    // 게이트 실수가 초록으로 보이는 유일한 경로라 여기서 막는다.
    for (const [, , output] of AREA_GATES) {
      expect(changesJob, `changes 잡이 ${output}을 내보내지 않습니다.`).toContain(`${output}:`);
    }
  });

  it('판별 스크립트의 모든 종료 경로가 다섯 출력을 함께 쓴다', () => {
    // emit 하나로만 출력을 쓰고, 이른 종료는 전부 emit/run_all을 거친다.
    // 어느 한 경로가 출력을 빠뜨리면 fail-closed(조용한 skip)가 된다.
    expect(changesJob).toContain('emit() {');
    expect(changesJob).toContain('run_all() { emit false true true true true; }');
    for (const key of ['docs_only', 'run_frontend', 'run_api', 'run_functions', 'run_rules']) {
      // 각 키는 emit 함수 안에서 딱 한 번만 쓰인다 — 흩어져 있으면 경로별로 어긋난다.
      const hits = changesJob.split(`echo "${key}=`).length - 1;
      expect(hits, `${key}을 emit 밖에서도 씁니다.`).toBe(1);
    }
  });

  it('비ASCII 경로에서도 판별이 풀리지 않는다', () => {
    // git 은 기본(core.quotePath=true)으로 한글 경로를 따옴표로 감싸고 8진 이스케이프한다.
    //   docs/plans/...-4건.md → "docs/plans/...-4ê±´.md"
    // 그러면 앞뒤 따옴표 때문에 ^docs/ 도 \.md$ 도 맞지 않아 docs-only·영역 판별이
    // 통째로 풀린다. fail-open 이라 위험하진 않지만 게이트가 없는 것과 같다.
    // 이 저장소는 docs/plans 에 한글 파일명을 쓴다 — PR #146 에서 실제로 그랬다.
    expect(changesJob, 'git diff 에 core.quotePath=false 가 없습니다.').toContain(
      "git -c core.quotePath=false diff --name-only",
    );
  });

  it('영역을 특정할 수 없는 변경은 전부 돈다 (fail-open)', () => {
    // shared/는 sync-faq가 api/src/lib으로 복사하고 src/도 함께 쓴다. 루트 설정·워크플로·
    // scripts/도 마찬가지로 영역을 가릴 수 없다. 허용 목록에 이것들이 **없어야** 전부 돈다.
    const known = changesJob.match(/KNOWN='([^']+)'/)?.[1] ?? '';
    expect(known, 'KNOWN 목록을 찾지 못했습니다.').not.toBe('');
    for (const global of ['shared/', 'scripts/', 'e2e/', 'package.json', 'tsconfig', '.github/']) {
      expect(known, `${global}이 영역 허용 목록에 들어가면 전역 커플링이 초록으로 샙니다.`)
        .not.toContain(global);
    }
    // 기준 커밋을 못 잡거나 변경 파일이 없으면 전부 돈다.
    expect(changesJob).toContain('기준 커밋을 특정하지 못했다 — 전부 돈다');
    expect(changesJob).toContain('변경 파일이 없다 — 전부 돈다');
  });

  it('문서만 바뀐 커밋에서는 소스 테스트 잡 넷이 전부 건너뛴다', () => {
    // docs_only 경로는 네 영역을 false로 내보낸다.
    expect(changesJob).toContain('emit true false false false false');
  });

  it('정적 검사와 보안 감사는 어떤 변경에서도 반드시 돈다', () => {
    // 문서 링크 검사·Functions 문서 동기화·시크릿 스캔·린트·타입 체크가 여기 있다.
    // 게이트가 붙으면 안 된다.
    expect(extractJob(ci, 'static', 'frontend')).not.toContain('needs.changes.outputs');
    expect(extractJob(ci, 'audit')).not.toContain('needs.changes.outputs');
  });

  it('배포도 문서 커밋에서 건너뛴다', () => {
    // Hosting·Functions·Rules 배포는 회당 6~7분이다(2026-09-05 실측: 하루 68분).
    const deploy = read('.github/workflows/deploy.yml');
    const changesJob = extractJob(deploy, 'changes', 'deploy');
    const deployJob = extractJob(deploy, 'deploy');

    expect(changesJob, 'deploy.yml에 문서 판정 잡이 없습니다.').not.toBe('');
    expect(deployJob).toContain("needs.changes.outputs.docs-only != 'true'");

    // 기준은 **실제로 배포된 것** — HEAD^가 아니다. 여러 커밋을 한 번에 push하면
    // HEAD^는 마지막 하나만 봐서, 앞 커밋이 코드였는데 마지막이 문서면 오판한다.
    expect(changesJob).toContain('--workflow=deploy.yml --status=success');
    expect(changesJob).not.toContain('HEAD^');

    // gh run list를 부르려면 actions:read가 필요하다 — 없으면 조회가 비고 fail-open으로
    // 매번 배포된다(조용히 절감이 사라진다).
    expect(changesJob).toMatch(/actions:\s*read/);

    // 수동 배포는 비상 경로다 — 판정 없이 반드시 나가야 한다.
    expect(changesJob).toContain("workflow_dispatch");
  });

  it('배포 판별도 fail-open이다 — 기준을 못 잡으면 배포한다', () => {
    // 반대로 실수하면 고친 것이 운영에 안 나간 채 초록으로 끝난다.
    const changesJob = extractJob(read('.github/workflows/deploy.yml'), 'changes', 'deploy');
    expect(changesJob).toContain('docs_only=false');
    expect(changesJob).toContain('git cat-file -e');
    expect(changesJob).toContain('git merge-base --is-ancestor');
    // CI와 같은 허용 목록을 쓴다 — 두 판정이 갈라지면 한쪽만 고쳐진다.
    expect(changesJob).toContain(String.raw`grep -qvE '(\.md$|^docs/|^LICENSE$)'`);
  });

  it('판별은 fail-open이다 — 기준을 못 잡으면 전부 돈다', () => {
    const changesJob = extractJob(ci, 'changes', 'static');
    // 세 갈래(기준 없음·0000…·없는 커밋) 모두 docs_only=false로 떨어져야 한다.
    expect(changesJob).toContain('0000000000000000000000000000000000000000');
    expect(changesJob).toContain('git cat-file -e');
    // 허용 목록 방식 — "문서가 아닌 것"을 나열하면 새 확장자마다 구멍이 난다.
    expect(changesJob).toContain(String.raw`grep -qvE '(\.md$|^docs/|^LICENSE$)'`);
  });
});

describe('운영 문서 계약', () => {
  const operations = read('OPERATIONS.md');

  it('파괴적 migration은 백업·배포·검증 후 별도 실행하고 DROP 뒤 rollback 한계를 알린다', () => {
    const destructiveSection = operations.slice(operations.indexOf('파괴적 마이그레이션'));
    expectTermsInOrder(destructiveSection, [
      'Neon 백업',
      'deploy_only',
      '/health/ready',
      '트래픽',
      'migrate_only',
      '재확인',
    ]);
    expect(destructiveSection).toMatch(/DROP[\s\S]*구 revision[\s\S]*rollback 불가/);
  });

  it('additive migration도 운영자가 별도 operation의 실행 순서를 선택한다', () => {
    const additiveSection = operations.slice(operations.indexOf('additive 마이그레이션'));
    expectTermsInOrder(additiveSection, ['migrate_only', 'deploy_only']);
  });

  it('롤백 문서가 없는 명령(hosting:rollback)을 안내하지 않는다', () => {
    // firebase CLI 에 그런 명령은 없다. 장애가 난 순간에야 드러나는 종류의 오류다.
    for (const doc of ['ROLLBACK.md', '.agent/workflows/rollback.md', '.agent/skills/troubleshoot-deployment/SKILL.md']) {
      expect(read(doc), doc).not.toMatch(/firebase hosting:rollback/);
    }
  });

  it('폐기된 차량·예약·캘린더 장애 항목이 없다', () => {
    expect(operations).not.toMatch(/티맵|TMap|TMAP|예약↔캘린더|requireReservationApproval/);
  });
});

// 2026-09-25 — JSON 키 → WIF 이중 모드. 변수 GCP_WIF_PROVIDER 로 고르고, 지우면 즉시 키로 돌아간다.
// 한쪽 경로만 남거나(키 경로가 사라지면 되돌리기 불가) 둘 다 동시에 돌면(인증 충돌) 안 된다.
describe('GitHub Actions 인증 이중 모드 계약', () => {
  const files = ['deploy.yml', 'deploy-api.yml', 'preview.yml', 'pg-backup.yml'] as const;

  it.each(files)('%s 는 OIDC 토큰 권한(id-token: write)을 가진다', (f) => {
    expect(read(`.github/workflows/${f}`)).toMatch(/^permissions:\r?\n(?: {2}.+\r?\n)* {2}id-token: write/m);
  });

  it.each(['deploy-api.yml', 'pg-backup.yml'] as const)('%s 는 한 단계에서 WIF·JSON 키 중 한쪽만 채운다', (f) => {
    const w = read(`.github/workflows/${f}`);
    expect(w).toContain('workload_identity_provider: ${{ vars.GCP_WIF_PROVIDER }}');
    expect(w).toMatch(/credentials_json: \$\{\{ !vars\.GCP_WIF_PROVIDER && secrets\.\w+ \|\| '' \}\}/);
    // 조건 없이 키를 넘기던 예전 형태가 남아 있으면 안 된다
    expect(w).not.toMatch(/credentials_json: \$\{\{ secrets\.\w+ \}\}/);
  });

  it.each(['deploy.yml', 'preview.yml'] as const)('%s 는 WIF 단계와 JSON 단계가 서로 반대 조건이다', (f) => {
    const w = read(`.github/workflows/${f}`);
    const wif = (w.match(/- name: GCP 인증 \(WIF\)\r?\n\s+if: [^\r\n]*vars\.GCP_WIF_PROVIDER != ''/g) ?? []).length;
    const json = (w.match(/- name: Firebase 자격증명 설정\r?\n\s+if: [^\r\n]*vars\.GCP_WIF_PROVIDER == ''/g) ?? []).length;
    const jsonAll = (w.match(/- name: Firebase 자격증명 설정/g) ?? []).length;
    expect(wif).toBeGreaterThan(0);
    expect(json).toBe(wif);
    expect(jsonAll, '조건 없는 JSON 자격증명 단계가 남아 있다').toBe(json);
  });
});

describe('배포 워크플로 공급망·출처 계약', () => {
  const deployApi = read('.github/workflows/deploy-api.yml');
  const deployWeb = read('.github/workflows/deploy.yml');

  it('workflow_run 배포는 같은 저장소의 push로 시작된 CI만 받는다 (체크아웃 전에 확인)', () => {
    // branches: [master] 필터는 브랜치 "이름"만 본다. 포크의 master 브랜치로 연 PR의 CI도
    // workflow_run을 일으키고, head_sha 체크아웃으로 포크 코드가 시크릿과 함께 배포될 수 있다.
    for (const job of [extractJob(deployApi, 'migration-guard', 'deploy-api'), extractJob(deployWeb, 'changes', 'deploy')]) {
      expectTermsInOrder(job, [
        "github.event.workflow_run.event",
        'github.event.workflow_run.head_repository.full_name',
        'actions/checkout',
      ]);
    }
  });

  it('GCP 자격증명을 다루는 서드파티 액션은 커밋 SHA로 고정한다', () => {
    // 태그는 옮겨질 수 있다. id-token: write 권한으로 self-hosted runner에서 돈다.
    for (const name of ['deploy-api.yml', 'deploy.yml', 'preview.yml', 'pg-backup.yml']) {
      const wf = read(`.github/workflows/${name}`);
      const refs = [...wf.matchAll(/uses:\s*google-github-actions\/[\w-]+@(\S+)/g)].map((m) => m[1]);
      expect(refs.length, name).toBeGreaterThan(0);
      for (const ref of refs) expect(ref, name).toMatch(/^[0-9a-f]{40}$/);
    }
  });

  it('모든 워크플로의 외부 액션은 40자 커밋 SHA로 고정한다', () => {
    // 2026-10-14 actions/* 까지 전부 고정했다(ci.yml 상단 주석의 후속 과제).
    // 목록을 하드코딩하지 않고 디렉터리를 읽는다 — 새 워크플로도 자동으로 걸린다.
    // 로컬 액션(./)·docker:// 는 태그가 없어 대상이 아니다. 주석 줄은 매칭하지 않는다.
    // 주의: 형식만 본다. SHA가 실제로 있는지는 CI가 돌아야 드러난다. annotated 태그는
    // git/ref 의 object.sha 가 태그 객체 SHA이므로 커밋까지 역참조해야 한다.
    const files = readdirSync(resolve(root, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f));
    let total = 0;
    for (const name of files) {
      const wf = read(`.github/workflows/${name}`);
      const refs = [...wf.matchAll(/^\s*(?:-\s+)?uses:\s*['"]?([^\s'"#]+)/gm)]
        .map((m) => m[1]!)
        .filter((ref) => !ref.startsWith('./') && !ref.startsWith('docker://'));
      total += refs.length;
      for (const ref of refs) expect(ref, `${name}: ${ref}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/);
    }
    expect(total).toBeGreaterThan(0);
  });

  it('dependabot이 고정된 액션 SHA를 갱신한다', () => {
    // SHA 고정의 유지 부담은 dependabot이 진다. 이 항목이 빠지면 SHA가 그대로 굳는다.
    expect(read('.github/dependabot.yml')).toMatch(/package-ecosystem:\s*github-actions/);
  });
});

// 셀프호스티드 러너는 사용자 PC(가정 Wi-Fi·WSL)에서 돈다. 2026-10-14 하루에 네트워크로만 두 번 깨졌다:
//   ① migrate_only 의 prisma migrate deploy 가 Neon 에 P1001 — 절전 복귀 3분 뒤였다.
//      이어서 걸려 있던 deploy_only 가 그대로 돌아 테이블 없는 API 가 나갔다.
//   ② Deploy 의 Functions·Rules 가 "Failed to make request to firebasestorage.googleapis.com".
// 코드는 맞았고 네트워크만 흔들렸다. 그 두 지점만 네트워크에 덜 기대게 고정한다.
// 2026-12-18 firebase-tools 16.x 가 나오면서(JDK 25 요구) 버전을 적지 않은 규칙 테스트가 코드 변경
// 없이 깨졌다. 배포·미리보기도 같은 방식으로 부르고 있었다. 전부 한 버전으로 고정한다.
describe('firebase-tools 버전 고정 계약', () => {
  const files = [
    'package.json',
    ...readdirSync(resolve(root, '.github/workflows')).filter((f) => f.endsWith('.yml')).map((f) => `.github/workflows/${f}`),
  ];
  const calls = files.flatMap((file) =>
    read(file)
      .split(/\r?\n/)
      .filter((line) => !/^\s*#/.test(line))
      .flatMap((line) => [...line.matchAll(/npx\s+(?:-\S+\s+)*firebase(?:-tools)?(@\S+)?/g)].map((m) => ({ file, version: m[1] }))),
  );

  it('npx 로 부르는 곳은 모두 같은 버전을 적는다', () => {
    expect(calls.length).toBeGreaterThanOrEqual(7);
    expect(calls.filter((c) => !/^@\d+\.\d+\.\d+$/.test(c.version ?? ''))).toEqual([]);
    expect(new Set(calls.map((c) => c.version)).size).toBe(1);
  });
});

// 운영 DB를 Neon(싱가포르)에서 Cloud SQL(서울)로 옮기는 스위치. 저장소 변수 하나로 세 곳이 같이 바뀌어야 한다.
describe('운영 DB 스위치(CLOUDSQL_INSTANCE) 계약', () => {
  const deployApi = read('.github/workflows/deploy-api.yml');
  const backup = read('.github/workflows/pg-backup.yml');
  const deployJob = extractJob(deployApi, 'deploy-api', 'migrate-api');
  const migrateJob = extractJob(deployApi, 'migrate-api');

  it('Cloud Run은 DB마다 다른 시크릿을 읽는다 (롤백한 옛 리비전이 새 주소를 읽지 않게)', () => {
    expect(deployJob).toContain('--update-secrets "DATABASE_URL=DATABASE_URL_CLOUDSQL:latest"');
    expect(deployJob).toContain('--clear-cloudsql-instances --update-secrets "DATABASE_URL=DATABASE_URL:latest"');
    expect(deployJob).toContain('--max-instances 8');
  });

  it('마이그레이션은 스위치가 켜지면 Auth Proxy를 거치고, Neon으로 조용히 되돌아가지 않는다', () => {
    expectTermsInOrder(migrateJob, ['cloud-sql-proxy', 'sha256sum -c', 'npx prisma migrate deploy']);
    expect(migrateJob).toContain(
      "DATABASE_URL: ${{ vars.CLOUDSQL_INSTANCE == '' && secrets.DATABASE_URL || secrets.DATABASE_URL_CLOUDSQL }}",
    );
  });

  it('Cloud SQL 백업은 러너로 내려받지 않고 서버가 GCS에 직접 쓴다', () => {
    expect(backup).toContain('gcloud sql export sql');
    for (const step of ['Install PostgreSQL client 17', 'pg_dump', 'GCS 업로드 + 체크섬']) {
      expect(backup.replace(/\r\n/g, '\n')).toContain(`- name: ${step}\n        if: \${{ vars.CLOUDSQL_INSTANCE == '' }}`);
    }
  });
});

describe('셀프호스티드 네트워크 내성 계약', () => {
  const deployApi = read('.github/workflows/deploy-api.yml');
  const deployWeb = read('.github/workflows/deploy.yml');

  it('운영 DB 마이그레이션 잡은 항상 GitHub 호스티드 러너에서 돈다', () => {
    // 드물게 손으로 거는 작업이라 분 비용이 거의 없고, 실패하면 뒤따르는 배포까지 위험해진다.
    const migrateJob = extractJob(deployApi, 'migrate-api');
    expect(migrateJob).toMatch(/runs-on:\s*ubuntu-latest\s*$/m);
    expect(migrateJob).not.toContain('DEPLOY_RUNNER');
  });

  it('Functions·Rules 배포는 네트워크 오류일 때만 한 번 다시 시도한다', () => {
    const start = deployWeb.indexOf('- name: Deploy Functions & Rules');
    const step = deployWeb.slice(start, deployWeb.indexOf('- name: Deploy Hosting', start));
    expect(start).toBeGreaterThan(-1);
    // 오늘 실제로 난 문구를 반드시 잡는다
    expect(step).toContain('Failed to make request');
    expect(step).toMatch(/ETIMEDOUT/);
    // 재시도는 한 번뿐이고, 네트워크 오류가 아니면 곧바로 실패시킨다
    expect(step.match(/deploy_functions_once/g)?.length).toBe(3); // 정의 1 + 호출 2
    expect(step).toMatch(/else\s+exit 1/);
    // Hosting 을 막지 않는 기존 구조(continue-on-error + 마지막에 실패 반영)는 그대로다
    expect(step).toContain('continue-on-error: true');
    expect(deployWeb).toContain("if: steps.deploy_functions.outcome == 'failure'");
  });
});

// 도입 당시(2026-11-02) 비공개 저장소라 GitHub 자동 머지·브랜치 보호(필수 체크)를 쓸 수 없어 라벨 기반
// 워크플로로 대신했다. 2026-12-22 master 보호 규칙을 켠 뒤에도 이 방식을 계속 쓴다.
// 머지는 master 를 바꾸는 쓰기 권한 작업이므로 무엇에 반응하고 무엇을 머지하는지를 고정한다.
describe('automerge 라벨 워크플로 계약', () => {
  const wf = read('.github/workflows/automerge.yml');
  const ciName = /^name:\s*(.+)$/m.exec(read('.github/workflows/ci.yml'))![1]!.trim();

  it('CI 워크플로가 끝났을 때와 라벨이 붙었을 때 반응한다 — CI 이름을 정확히 참조한다', () => {
    expect(wf).toContain(`workflows: ["${ciName}"]`);
    expect(wf).toMatch(/types:\s*\[completed\]/);
    expect(wf).toMatch(/pull_request_target:\s*\n\s*types:\s*\[labeled\]/);
  });

  it('PR 이벤트로 돈 CI 가 성공했을 때만 머지를 시도한다', () => {
    expect(wf).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(wf).toContain("github.event.workflow_run.event == 'pull_request'");
  });

  it('PR 코드를 체크아웃하지 않는다 — 쓰기 토큰과 함께 남의 코드를 실행하지 않는다', () => {
    expect(wf).not.toContain('actions/checkout');
    expect(wf).not.toMatch(/^\s*-?\s*run:.*\b(npm|npx|node)\b/m);
  });

  it('CI 가 검증한 그 커밋일 때만, 라벨이 있는 같은 저장소의 PR만 머지한다', () => {
    expect(wf).toContain("const LABEL = 'automerge'");
    expect(wf).toMatch(/head\.repo\?\.full_name\s*!==/);
    expect(wf).toMatch(/pr\.draft/);
    // 머지 API 에 sha 를 넘겨, 그사이 새 커밋이 올라왔으면 GitHub 가 거부하게 한다
    expect(wf).toMatch(/pulls\.merge\(\{[^}]*sha:\s*headSha/s);
    expect(wf).toContain("merge_method: 'squash'");
  });

  it('라벨 경로는 그 커밋의 CI 가 이미 성공했는지 확인한 뒤에만 머지한다', () => {
    expect(wf).toMatch(/workflow_id:\s*'ci\.yml'/);
    expect(wf).toMatch(/head_sha:\s*headSha/);
    expect(wf).toMatch(/conclusion\s*!==\s*'success'/);
  });

  it('GITHUB_TOKEN 이 아닌 별도 토큰으로 머지한다 — 기본 토큰의 push 는 master CI·배포를 일으키지 않는다', () => {
    expect(wf).not.toMatch(/github-token:\s*\$\{\{\s*(secrets\.GITHUB_TOKEN|github\.token)/);
    // 머지 호출은 한 곳뿐이고, 그 단계가 AUTOMERGE_TOKEN 을 쓴다
    expect(wf.match(/pulls\.merge\(/g)?.length).toBe(1);
    expectTermsInOrder(wf, ['github-token: ${{ secrets.AUTOMERGE_TOKEN }}', 'pulls.merge(']);
  });

  it('머지할 PR 이 있을 때만 머지 토큰을 요구한다 — 라벨 없는 PR 의 CI 마다 실패로 남지 않게', () => {
    expect(wf).toMatch(/core\.setOutput\('prs'/);
    expect(wf.match(/if: steps\.pick\.outputs\.prs != '\[\]'/g)?.length).toBe(2);
  });
});

// 2026-12-05 저장소를 공개로 바꾼 날 붙인 AI 리뷰. 시크릿(API 키)과 쓰기 토큰을 다루면서 PR 코드를
// 실행하므로, 포크 PR·셀프호스티드 러너에 닿지 않는다는 전제를 문자열로 고정한다.
describe('AI PR 리뷰 워크플로 계약', () => {
  const wf = read('.github/workflows/pr-review.yml');
  // 주석 속 설명("pull_request_target 으로 바꾸면…")은 설정이 아니다
  const body = wf.split(/\r?\n/).filter((l) => !l.trim().startsWith('#')).join('\n');

  it('pull_request 로만 돈다 — pull_request_target 은 포크 코드를 시크릿과 함께 실행한다', () => {
    expect(body).toMatch(/^on:\s*\n\s+pull_request:/m);
    expect(body).not.toContain('pull_request_target');
    expect(body).not.toContain('workflow_run');
  });

  it('같은 저장소의 PR 만, dependabot·초안은 빼고 리뷰한다', () => {
    expect(body).toContain('github.event.pull_request.head.repo.full_name == github.repository');
    // github.actor 는 "이벤트를 일으킨 사람"이다 — 사람이 dependabot PR 에 review:again 을 붙이면
    // 그 사람이 actor 가 되어 걸러지지 않는다. PR 작성자로 판별한다(PR #334 AI 리뷰 지적).
    expect(body).toContain("github.event.pull_request.user.login != 'dependabot[bot]'");
    expect(body).not.toContain('github.actor');
    expect(body).toContain('!github.event.pull_request.draft');
  });

  it('겹친 실행 정리는 잡 수준에서 한다 — 건너뛸 라벨 이벤트가 진행 중인 리뷰를 취소하지 않게', () => {
    // 워크플로 최상위 concurrency 는 잡 if 로 건너뛸 실행도 그룹에 넣는다. 라벨을 단 채로 PR 을
    // 열면 opened 직후 labeled 가 와서 opened 리뷰를 취소하고, 자신은 건너뛴다(PR #334 AI 리뷰 지적).
    expect(body).not.toMatch(/^concurrency:/m);
    expect(body).toMatch(/^ {4}concurrency:\n {6}group: pr-review-/m);
  });

  it('체크아웃 자격 증명을 남기지 않는다 — npm ci 의 설치 스크립트가 토큰을 읽지 못하게', () => {
    expect(body).toMatch(/actions\/checkout@[0-9a-f]{40}[^\n]*\n(?: {8}.+\n)*? {8}with:\n {10}persist-credentials: false/);
  });

  it('GitHub 호스티드 러너에 고정한다 — CI_RUNNER·DEPLOY_RUNNER 변수를 따르지 않는다', () => {
    const runsOn = [...body.matchAll(/runs-on:\s*(.+)/g)].map((m) => m[1]!.trim());
    expect(runsOn).toEqual(['ubuntu-latest']);
    expect(body).not.toMatch(/self-hosted|vars\.(CI|DEPLOY)_RUNNER/);
  });

  it('토큰 권한은 읽기 + PR 코멘트뿐이다', () => {
    expect(body).toMatch(/^permissions:\n {2}contents: read\n {2}pull-requests: write\n(?! )/m);
  });

  it('push 마다 돌지 않는다 — 열릴 때와 review:again 라벨일 때만', () => {
    expect(body).toContain('types: [opened, reopened, ready_for_review, labeled]');
    expect(body).not.toContain('synchronize');
    expect(body).toContain("github.event.label.name == 'review:again'");
  });

  it('API 키가 없으면 설치·실행 없이 성공으로 끝난다', () => {
    expect(body).toContain("secrets.ANTHROPIC_API_KEY != ''");
    expect(body).toContain("secrets.GEMINI_API_KEY != ''");
    // 체크아웃·setup-node·설치·실행 네 단계가 모두 키 게이트 뒤에 있다
    expect(body.match(/if: steps\.keys\.outputs\.any == 'true'/g)?.length).toBe(4);
    // 한쪽 키만 있을 때도, 고른 모델의 키가 없으면 실패가 아니라 건너뛴다
    expect(read('scripts/pr-review.ts')).toMatch(/if \(!apiKey\) \{[\s\S]*?return;/);
  });
});

describe('러너 고정 — 공개 저장소는 GitHub 호스티드에서만 돈다(2026-12-05)', () => {
  // 저장소가 공개라 아무나 PR 을 열 수 있다. runs-on 이 변수(CI_RUNNER·DEPLOY_RUNNER)를 따르면
  // 변수 하나만 다시 만들어도 PR 코드가 사용자 PC 의 셀프호스티드 러너에서 돈다.
  // 그래서 모든 잡의 runs-on 을 ubuntu-latest 로 박아 둔다.
  const workflows = readdirSync(resolve(root, '.github/workflows')).filter((f) => /\.ya?ml$/.test(f));

  it.each(workflows)('%s 의 모든 잡이 ubuntu-latest 에서 돈다', (file) => {
    const body = read(`.github/workflows/${file}`);
    const runsOn = [...body.matchAll(/^\s*runs-on:\s*(.+?)\s*$/gm)].map((m) => m[1]);
    expect(runsOn.length, `${file} 에 runs-on 이 없습니다.`).toBeGreaterThan(0);
    for (const value of runsOn) expect(value, `${file}: runs-on 은 ubuntu-latest 여야 합니다.`).toBe('ubuntu-latest');
    // 주석에서 옛 변수 이름을 설명하는 것은 괜찮다 — 실행되는 줄만 본다
    const code = body.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n');
    expect(code).not.toMatch(/vars\.(CI|DEPLOY)_RUNNER/);
  });
});
