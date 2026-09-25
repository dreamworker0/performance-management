/**
 * 로그인 뒤 E2E(authenticated-flows.spec.ts)가 "실제로 돌았는지" 확인한다 (nightly.yml).
 *
 * 인증 시나리오는 E2E_API_BASE 가 없으면 통째로 skip 되고, skip 은 Playwright 기준으로 실패가
 * 아니다. 그래서 배선(에뮬레이터·API·DB)이 한 군데만 끊겨도 야간 검증은 초록으로 보인다 —
 * 2026-09-25 평가에서 실제로 그 상태였다(nightly 에 E2E_API_BASE 가 없어 한 번도 안 돌았다).
 * Lighthouse 의 NaN 사건(check-lighthouse-report.ts)과 같은 종류의 함정이라 같은 방식으로 막는다.
 *
 *   - Playwright JSON 리포트에서 authenticated-flows.spec.ts 의 테스트를 모은다
 *   - 한 건 이상이어야 하고, skipped 가 하나도 없어야 한다
 *
 * 실행: npx tsx scripts/check-authenticated-e2e.ts <playwright-json-report>
 */
import { readFileSync, existsSync } from 'node:fs';

const TARGET_FILE = 'authenticated-flows.spec.ts';

interface JsonTest { status?: string; results?: Array<{ status?: string }> }
interface JsonSpec { title: string; file?: string; tests?: JsonTest[] }
interface JsonSuite { title: string; file?: string; specs?: JsonSpec[]; suites?: JsonSuite[] }

const reportPath = process.argv[2];
if (!reportPath || !existsSync(reportPath)) {
  console.error(`❌ Playwright JSON 리포트가 없다: ${reportPath ?? '(경로 없음)'}`);
  process.exit(1);
}

const report = JSON.parse(readFileSync(reportPath, 'utf8')) as { suites?: JsonSuite[] };

const found: Array<{ title: string; status: string }> = [];
function walk(suite: JsonSuite, file?: string) {
  const f = suite.file ?? file;
  for (const spec of suite.specs ?? []) {
    const specFile = spec.file ?? f ?? '';
    if (!specFile.endsWith(TARGET_FILE)) continue;
    for (const t of spec.tests ?? []) {
      // 재시도가 있으면 마지막 결과가 판정이다
      const last = t.results?.at(-1)?.status ?? t.status ?? 'unknown';
      found.push({ title: spec.title, status: last });
    }
  }
  for (const child of suite.suites ?? []) walk(child, f);
}
for (const s of report.suites ?? []) walk(s);

if (found.length === 0) {
  console.error(`❌ ${TARGET_FILE} 테스트가 리포트에 한 건도 없다 — 인증 시나리오가 실행되지 않았다.`);
  process.exit(1);
}
const skipped = found.filter((t) => t.status === 'skipped');
if (skipped.length > 0) {
  console.error(
    `❌ 인증 시나리오 ${skipped.length}/${found.length}건이 skip 됐다 — E2E_API_BASE·에뮬레이터·API·DB 배선을 확인하라.\n` +
      skipped.map((t) => `  - ${t.title}`).join('\n'),
  );
  process.exit(1);
}
console.log(`✅ 인증 시나리오 ${found.length}건이 실제로 실행됐다: ${[...new Set(found.map((t) => t.status))].join(', ')}`);
