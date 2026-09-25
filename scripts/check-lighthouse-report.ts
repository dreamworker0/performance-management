/**
 * Lighthouse 결과가 "실제로 앱을 잰 것"인지 확인한다 (nightly.yml).
 *
 * 2026-09-12에 Lighthouse를 걷어낸 이유: 정적 프리뷰(staticDistDir)를 재느라 앱이 부팅되지
 * 않아 accessibility·best-practices가 NaN으로 나왔는데, 전 항목이 warn이라 run은 계속
 * success였다. LHCI 단언은 점수가 비어도 조용히 넘어갈 수 있으므로, 여기서 따로 막는다.
 *
 *   - 모든 run의 네 카테고리 점수가 유한한 숫자인가
 *   - DOM 요소 수가 MIN_DOM_NODES 이상인가 — 빈 #root 셸만 있으면 수십 개에 그친다
 *     (2026-09-25 로컬 실측: 로그인 화면 218개)
 *
 * 실행: npx tsx scripts/check-lighthouse-report.ts [lhci-report]
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MIN_DOM_NODES = 100;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'] as const;

interface ManifestEntry {
  url: string;
  jsonPath: string;
  summary: Record<string, number | null>;
}

const dir = process.argv[2] ?? 'lhci-report';
const manifestPath = join(dir, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`❌ ${manifestPath} 가 없다 — Lighthouse 가 결과를 남기지 않았다.`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ManifestEntry[];
if (manifest.length === 0) {
  console.error('❌ Lighthouse run 이 0건이다.');
  process.exit(1);
}

const problems: string[] = [];
for (const entry of manifest) {
  for (const cat of CATEGORIES) {
    const score = entry.summary[cat];
    if (typeof score !== 'number' || !Number.isFinite(score)) {
      problems.push(`${entry.url} — ${cat} 점수가 비어 있다(${String(score)})`);
    }
  }
  const report = JSON.parse(readFileSync(entry.jsonPath, 'utf8')) as {
    audits?: { 'dom-size'?: { numericValue?: number } };
  };
  const nodes = report.audits?.['dom-size']?.numericValue ?? 0;
  if (nodes < MIN_DOM_NODES) {
    problems.push(`${entry.url} — DOM 요소 ${nodes}개(< ${MIN_DOM_NODES}). 앱이 부팅되지 않은 빈 셸을 잰 것으로 보인다`);
  }
}

if (problems.length > 0) {
  console.error('❌ Lighthouse 결과를 믿을 수 없다:\n' + problems.map((p) => `  - ${p}`).join('\n'));
  process.exit(1);
}

for (const entry of manifest) {
  console.log(`✅ ${entry.url} ${JSON.stringify(entry.summary)}`);
}
