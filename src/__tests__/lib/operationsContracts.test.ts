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
  const deployJob = extractJob(workflow, 'deploy-api', 'migrate-api');
  const migrateJob = extractJob(workflow, 'migrate-api');

  it('배포와 마이그레이션을 상호 배타적인 수동 operation으로 실행한다', () => {
    expect(workflow).toMatch(/operation:\s*\r?\n(?: {8}.+\r?\n)* {8}type: choice/);
    expect(workflow).toContain('- deploy_only');
    expect(workflow).toContain('- migrate_only');
    expect(workflow).not.toContain('run_migration');

    expect(deployJob).toContain("if: ${{ inputs.operation == 'deploy_only' }}");
    expect(deployJob).toContain('gcloud run deploy performance-management-api');
    expect(deployJob).not.toContain('prisma migrate deploy');

    expect(migrateJob).toContain("if: ${{ inputs.operation == 'migrate_only' }}");
    expect(migrateJob).toContain('npx prisma migrate deploy');
    expect(migrateJob).not.toContain('gcloud run deploy');
  });

  it('deploy_only가 readiness와 최신 revision 트래픽을 검증한다', () => {
    expect(deployJob).toContain('/health/ready');
    expect(deployJob).toContain('latestReadyRevisionName');
    expect(deployJob).toContain('status.traffic');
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
