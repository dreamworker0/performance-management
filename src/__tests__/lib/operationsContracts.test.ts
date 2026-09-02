// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path: string) => readFileSync(resolve(root, path), 'utf8');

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

  it('자동 배포는 비활성이지만 재개 배선은 갖춰져 있다', () => {
    // 배포 전용 SA가 없어 자동 트리거는 주석 상태다(README 아닌 워크플로 주석에 사유 기록).
    // 경로는 api/**로 좁혀둔다 — 프론트 전용 push가 컨테이너를 재빌드하지 않게.
    expect(workflow).toMatch(/#\s*push:/);
    expect(workflow).toMatch(/#\s+- 'api\/\*\*'/);

    // 재개 시 곧바로 동작하도록 배선은 유지한다.
    expect(deployJob).toContain('needs: [migration-guard]');
    expect(deployJob).toContain(
      "github.event_name == 'push' || inputs.operation == 'deploy_only'",
    );
    // 가드가 skip(수동 실행)인 경우는 통과, failure인 경우만 배포를 막는다.
    expect(deployJob).toContain("needs.migration-guard.result != 'failure'");
  });

  it('새 마이그레이션이 섞인 push는 자동 배포를 중단시킨다 (판정 불가도 실패 처리)', () => {
    expect(guardJob).toContain("if: ${{ github.event_name == 'push' }}");
    // 마이그레이션 디렉토리 변경 여부로 판정한다.
    expect(guardJob).toContain('api/prisma/migrations');
    // 이전 SHA를 못 찾으면 통과시키지 않는다 — fail-closed.
    expect(guardJob).toContain('git cat-file -e');
    expect(guardJob).toMatch(/exit 1/);
    // 가드 자신은 배포도 마이그레이션도 수행하지 않는다.
    expect(guardJob).not.toContain('gcloud run deploy');
    expect(guardJob).not.toContain('prisma migrate deploy');
  });

  it('deploy_only가 readiness와 최신 revision 트래픽을 검증한다', () => {
    expect(deployJob).toContain('/health/ready');
    expect(deployJob).toContain('latestReadyRevisionName');
    expect(deployJob).toContain('status.traffic');
  });

  it('배포 리비전에 커밋 SHA를 SENTRY_RELEASE로 새긴다', () => {
    // 배포본이 어느 커밋인지 리비전에 남지 않아 생성 시각으로 추론해야 했다.
    // 커밋 SHA를 리비전 env에 새겨 `gcloud run revisions describe`로 직접 읽게 한다.
    expect(deployJob).toMatch(/--update-env-vars\s+"SENTRY_RELEASE=\$\{GITHUB_SHA\}"/);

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

  it('폐기된 차량·예약·캘린더 장애 항목이 없다', () => {
    expect(operations).not.toMatch(/티맵|TMap|TMAP|예약↔캘린더|requireReservationApproval/);
  });
});

describe('공휴일 동기화 일정 계약', () => {
  it('문서와 Functions 주석이 실제 매월 1일 06:00 KST 일정과 일치한다', () => {
    const syncHolidays = read('functions/src/syncHolidays.ts');
    expect(syncHolidays).toContain('schedule: "0 6 1 * *"');
    expect(syncHolidays).toContain('timeZone: "Asia/Seoul"');

    const scheduleSources = [
      'README.md',
      'docs/API_FALLBACK.md',
      'docs/FIRESTORE_BOUNDARY.md',
      'docs/FUNCTIONS_REFERENCE.md',
      'functions/src/index.ts',
      'functions/src/syncHolidays.ts',
      'scripts/generate-functions-doc.ts',
    ].map(read);

    for (const source of scheduleSources) {
      expect(source).toContain('매월 1일 06:00 KST');
      expect(source).not.toMatch(/매일(?: 오전)? 6시|오전 6시마다/);
      expect(source).not.toContain('schedule: "0 6 * * *"');
    }
  });
});
